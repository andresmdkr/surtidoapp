import { createHash, createPrivateKey, webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import { XMLParser } from 'fast-xml-parser';
import * as pkijs from 'pkijs';
import type { Pool } from '../../../db/pool.js';
import { ErrorArca } from './tipos.js';

pkijs.setEngine('node', new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as never, subtle: webcrypto.subtle as never }));

const OID_DATOS = '1.2.840.113549.1.7.1';
const OID_DATOS_FIRMADOS = '1.2.840.113549.1.7.2';

const aBuffer = (pem: string): ArrayBuffer => {
  const der = Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
  return der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength) as ArrayBuffer;
};

/** Pedido de ticket de acceso (TRA) para un servicio, válido unos minutos antes y después de ahora. */
export function crearTra(servicio: string, ahora: Date, idUnico = Math.floor(ahora.getTime() / 1000)): string {
  const formato = (d: Date): string => `${d.toISOString().slice(0, 19)}-00:00`;
  const desde = new Date(ahora.getTime() - 10 * 60_000);
  const hasta = new Date(ahora.getTime() + 10 * 60_000);
  return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${idUnico}</uniqueId><generationTime>${formato(desde)}</generationTime><expirationTime>${formato(hasta)}</expirationTime></header><service>${servicio}</service></loginTicketRequest>`;
}

/** Firma el TRA con el certificado y la clave privada (CMS/PKCS#7, SHA-256) y lo devuelve en base64. */
export async function firmarTra(tra: string, certificadoPem: string, clavePem: string): Promise<string> {
  const contenido = new TextEncoder().encode(tra).buffer as ArrayBuffer;
  const certificado = pkijs.Certificate.fromBER(aBuffer(certificadoPem));
  const clavePkcs8 = createPrivateKey(clavePem).export({ type: 'pkcs8', format: 'der' });
  const clave = await webcrypto.subtle.importKey('pkcs8', clavePkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);

  const firmado = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID_DATOS, eContent: new asn1js.OctetString({ valueHex: contenido }) }),
    signerInfos: [new pkijs.SignerInfo({ version: 1, sid: new pkijs.IssuerAndSerialNumber({ issuer: certificado.issuer, serialNumber: certificado.serialNumber }) })],
    certificates: [certificado],
  });
  await firmado.sign(clave as never, 0, 'SHA-256', contenido);
  const cms = new pkijs.ContentInfo({ contentType: OID_DATOS_FIRMADOS, content: firmado.toSchema(true) });
  return Buffer.from(cms.toSchema().toBER(false)).toString('base64');
}

const analizador = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

export interface TicketAcceso {
  token: string;
  sign: string;
  expiraEn: Date;
}

export interface ConfigWsaa {
  pool: Pool;
  ambiente: 'homologacion' | 'produccion';
  url: string;
  certificadoPem: string;
  clavePem: string;
  servicio: string;
  fetch?: typeof fetch;
}

/** Identifica un certificado: ARCA entrega un único token vigente por certificado y servicio, sin importar para qué CUIT se use. */
export const huellaDelCertificado = (certificadoPem: string): string => createHash('sha256').update(certificadoPem.replace(/s+/g, '')).digest('hex');

/** Margen: se pide un token nuevo cuando al vigente le queda menos de esto. */
const MARGEN_MS = 5 * 60_000;

/** Pide el token a ARCA (WSAA `loginCms`). */
export async function pedirTicket(c: Omit<ConfigWsaa, 'pool' | 'ambiente'>, ahora = new Date()): Promise<TicketAcceso> {
  const cms = await firmarTra(crearTra(c.servicio, ahora), c.certificadoPem, c.clavePem);
  const sobre = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;
  let texto: string;
  try {
    const respuesta = await (c.fetch ?? fetch)(c.url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' }, body: sobre, signal: AbortSignal.timeout(20_000) });
    texto = await respuesta.text();
  } catch (error) {
    throw new ErrorArca('SIN_CONEXION', `No se pudo conectar con ARCA para autenticarse: ${(error as Error).message}`);
  }

  const cuerpo = analizador.parse(texto)?.Envelope?.Body;
  const falla = cuerpo?.Fault;
  if (falla) {
    const detalle = String(falla.faultstring ?? 'error desconocido');
    if (/ya posee un TA valido|alreadyAuthenticated/i.test(`${falla.faultcode} ${detalle}`)) {
      throw new ErrorArca('TOKEN_EXISTENTE', 'ARCA ya entregó un token vigente para este certificado y no permite pedir otro hasta que venza (dura 12 horas). Si otro sistema usa el mismo certificado, hay que compartir el token o usar un certificado distinto.');
    }
    throw new ErrorArca('AUTENTICACION', `ARCA rechazó la autenticación: ${detalle}`);
  }
  const interno = cuerpo?.loginCmsResponse?.loginCmsReturn;
  const ticket = typeof interno === 'string' ? analizador.parse(interno)?.loginTicketResponse : undefined;
  const token = ticket?.credentials?.token;
  const sign = ticket?.credentials?.sign;
  const vence = ticket?.header?.expirationTime;
  if (!token || !sign || !vence) throw new ErrorArca('RESPUESTA_INVALIDA', 'ARCA devolvió una respuesta de autenticación que no se pudo interpretar.');
  return { token, sign, expiraEn: new Date(vence) };
}

/**
 * Token vigente del certificado: el guardado en la base si todavía sirve; si no, uno nuevo que se guarda. Se serializa
 * con un bloqueo para que dos pedidos simultáneos no intenten autenticarse a la vez (ARCA rechazaría el segundo).
 */
export async function obtenerTicket(config: ConfigWsaa): Promise<TicketAcceso> {
  const { pool, ambiente, servicio } = config;
  const huella = huellaDelCertificado(config.certificadoPem);
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`arca-token:${huella}:${ambiente}:${servicio}`]);
    const { rows } = await cliente.query<{ token: string; sign: string; expira_en: Date }>(
      'SELECT token, sign, expira_en FROM arca_tokens WHERE huella = $1 AND servicio = $2 AND ambiente = $3',
      [huella, servicio, ambiente],
    );
    const guardado = rows[0];
    if (guardado && guardado.expira_en.getTime() - Date.now() > MARGEN_MS) {
      await cliente.query('COMMIT');
      return { token: guardado.token, sign: guardado.sign, expiraEn: guardado.expira_en };
    }
    const nuevo = await pedirTicket(config);
    await cliente.query(
      `INSERT INTO arca_tokens (huella, servicio, ambiente, token, sign, expira_en) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (huella, servicio, ambiente) DO UPDATE SET token = EXCLUDED.token, sign = EXCLUDED.sign, expira_en = EXCLUDED.expira_en, creado_en = NOW()`,
      [huella, servicio, ambiente, nuevo.token, nuevo.sign, nuevo.expiraEn],
    );
    await cliente.query('COMMIT');
    return nuevo;
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    cliente.release();
  }
}
