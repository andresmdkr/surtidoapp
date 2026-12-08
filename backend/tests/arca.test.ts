import { webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODIGO_COMPROBANTE, codigoAlicuota, desglosarIva, numeroDeComprobante, tipoDeFactura, urlDeQr } from '../src/dominio/facturacion.js';
import { ErrorArca } from '../src/modulos/facturacion/arca/tipos.js';
import { crearTra, firmarTra, obtenerTicket, pedirTicket } from '../src/modulos/facturacion/arca/wsaa.js';
import { EmisorReal } from '../src/modulos/facturacion/arca/wsfe.js';
import { crearEntorno, type Entorno } from './ayudantes.js';

/** Certificado autofirmado y su clave, solo para probar la firma (no sirve ante ARCA). */
async function certificadoDePrueba(): Promise<{ certificadoPem: string; clavePem: string }> {
  pkijs.setEngine('prueba', new pkijs.CryptoEngine({ name: 'prueba', crypto: webcrypto as never, subtle: webcrypto.subtle as never }));
  const par = (await webcrypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as unknown as { publicKey: never; privateKey: never };
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ value: 1 });
  const nombre = new pkijs.RelativeDistinguishedNames({ typesAndValues: [new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: 'prueba' }) })] });
  cert.issuer = nombre;
  cert.subject = nombre;
  cert.notBefore.value = new Date(Date.now() - 86_400_000);
  cert.notAfter.value = new Date(Date.now() + 365 * 86_400_000);
  await cert.subjectPublicKeyInfo.importKey(par.publicKey);
  await cert.sign(par.privateKey, 'SHA-256');
  const aPem = (der: ArrayBuffer, tipo: string): string => `-----BEGIN ${tipo}-----\n${Buffer.from(der).toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END ${tipo}-----\n`;
  return { certificadoPem: aPem(cert.toSchema().toBER(false), 'CERTIFICATE'), clavePem: aPem(await webcrypto.subtle.exportKey('pkcs8', par.privateKey), 'PRIVATE KEY') };
}

const sobreLogin = (token: string, vence: Date): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><loginCmsResponse xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><loginCmsReturn>${('<?xml version="1.0" encoding="UTF-8"?><loginTicketResponse version="1.0"><header><expirationTime>' + vence.toISOString() + '</expirationTime></header><credentials><token>' + token + '</token><sign>firma-' + token + '</sign></credentials></loginTicketResponse>').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse></soapenv:Body></soapenv:Envelope>`;

const sobreWsfe = (operacion: string, resultado: string): string =>
  `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${operacion}Response xmlns="http://ar.gov.afip.dif.FEV1/"><${operacion}Result>${resultado}</${operacion}Result></${operacion}Response></soap:Body></soap:Envelope>`;

describe('reglas de facturación (dominio)', () => {
  it('elige el tipo de factura según emisor y receptor', () => {
    expect(tipoDeFactura('responsable_inscripto', 'responsable_inscripto')).toBe('A');
    expect(tipoDeFactura('responsable_inscripto', 'monotributo')).toBe('A');
    expect(tipoDeFactura('responsable_inscripto', 'consumidor_final')).toBe('B');
    expect(tipoDeFactura('responsable_inscripto', 'exento')).toBe('B');
    expect(tipoDeFactura('monotributo', 'responsable_inscripto')).toBe('C');
    expect(tipoDeFactura('exento', 'consumidor_final')).toBeNull();
  });
  it('agrupa el IVA por alícuota y traduce los códigos de ARCA', () => {
    expect(desglosarIva([{ alicuotaIva: 21, neto: 1000, iva: 210 }, { alicuotaIva: 10.5, neto: 500, iva: 53 }, { alicuotaIva: 21, neto: 200, iva: 42 }])).toEqual([
      { alicuota: 10.5, baseImponible: 500, importe: 53 },
      { alicuota: 21, baseImponible: 1200, importe: 252 },
    ]);
    expect([codigoAlicuota(21), codigoAlicuota(10.5), codigoAlicuota(27), codigoAlicuota(0)]).toEqual([5, 4, 6, 3]);
    expect(() => codigoAlicuota(13)).toThrow(/no está soportada/);
    expect(CODIGO_COMPROBANTE).toEqual({ A: 1, B: 6, C: 11 });
  });
  it('formatea el número y arma el QR de ARCA', () => {
    expect(numeroDeComprobante(1, 12)).toBe('0001-00000012');
    const url = urlDeQr({ fecha: '2026-10-05', cuitEmisor: '30-71234567-1', puntoVenta: 1, tipoComprobante: 6, numero: 12, importe: '1210.00', tipoDocReceptor: 80, nroDocReceptor: '30712345678', cae: '70123456789012' });
    expect(url.startsWith('https://www.afip.gob.ar/fe/qr/?p=')).toBe(true);
    expect(JSON.parse(Buffer.from(url.split('?p=')[1]!, 'base64').toString())).toEqual({ ver: 1, fecha: '2026-10-05', cuit: 30712345671, ptoVta: 1, tipoCmp: 6, nroCmp: 12, importe: 1210, moneda: 'PES', ctz: 1, tipoDocRec: 80, nroDocRec: 30712345678, tipoCodAut: 'E', codAut: 70123456789012 });
  });
});

describe('autenticación con ARCA (WSAA)', () => {
  let e: Entorno;
  let cert: { certificadoPem: string; clavePem: string };
  beforeAll(async () => {
    e = await crearEntorno();
    cert = await certificadoDePrueba();
  });
  afterAll(async () => {
    await e.cerrar();
  });

  it('el pedido de ticket pide el servicio indicado, con una ventana de validez', () => {
    const tra = crearTra('wsfe', new Date('2026-10-05T12:00:00Z'));
    expect(tra).toContain('<service>wsfe</service>');
    expect(tra).toContain('<generationTime>2026-10-05T11:50:00-00:00</generationTime>');
    expect(tra).toContain('<expirationTime>2026-10-05T12:10:00-00:00</expirationTime>');
  });

  it('firma el ticket con el certificado: la firma se verifica y el contenido va incluido', async () => {
    const tra = crearTra('wsfe', new Date());
    const cms = await firmarTra(tra, cert.certificadoPem, cert.clavePem);
    const buffer = Buffer.from(cms, 'base64');
    const info = pkijs.ContentInfo.fromBER(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    expect(info.contentType).toBe('1.2.840.113549.1.7.2');
    const firmado = new pkijs.SignedData({ schema: info.content });
    const contenido = Buffer.from((firmado.encapContentInfo.eContent as asn1js.OctetString).getValue()).toString();
    expect(contenido).toBe(tra);
    expect(await firmado.verify({ signer: 0, checkChain: false, trustedCerts: [] })).toBe(true);
  });

  it('interpreta el token que entrega ARCA y lo guarda: la segunda vez no vuelve a pedirlo', async () => {
    let pedidos = 0;
    const vence = new Date(Date.now() + 12 * 3_600_000);
    const fetchFalso = (async () => {
      pedidos += 1;
      return new Response(sobreLogin(`token-${pedidos}`, vence));
    }) as unknown as typeof fetch;
    const config = { pool: e.pool, ambiente: 'homologacion' as const, url: 'https://arca.test/wsaa', certificadoPem: cert.certificadoPem, clavePem: cert.clavePem, servicio: 'wsfe', fetch: fetchFalso };
    const primero = await obtenerTicket(config);
    const segundo = await obtenerTicket(config);
    expect(primero).toMatchObject({ token: 'token-1', sign: 'firma-token-1' });
    expect(segundo.token).toBe('token-1');
    expect(pedidos).toBe(1);

    // Si el guardado está por vencer, pide uno nuevo.
    await e.pool.query("UPDATE arca_tokens SET expira_en = NOW() + INTERVAL '2 minutes'");
    expect((await obtenerTicket(config)).token).toBe('token-2');
  });

  it('pedidos simultáneos comparten un único pedido de token', async () => {
    await e.pool.query('DELETE FROM arca_tokens');
    let pedidos = 0;
    const fetchFalso = (async () => {
      pedidos += 1;
      await new Promise((ok) => setTimeout(ok, 50));
      return new Response(sobreLogin(`simultaneo-${pedidos}`, new Date(Date.now() + 12 * 3_600_000)));
    }) as unknown as typeof fetch;
    const config = { pool: e.pool, ambiente: 'homologacion' as const, url: 'x', certificadoPem: cert.certificadoPem, clavePem: cert.clavePem, servicio: 'wsfe', fetch: fetchFalso };
    const tickets = await Promise.all([obtenerTicket(config), obtenerTicket(config), obtenerTicket(config)]);
    expect(new Set(tickets.map((t) => t.token)).size).toBe(1);
    expect(pedidos).toBe(1);
  });

  it('con la delegación, varias distribuidoras (CUIT distintos) comparten el token de un mismo certificado', async () => {
    await e.pool.query('DELETE FROM arca_tokens');
    let pedidos = 0;
    const fetchFalso = (async () => {
      pedidos += 1;
      return new Response(sobreLogin(`delegado-${pedidos}`, new Date(Date.now() + 12 * 3_600_000)));
    }) as unknown as typeof fetch;
    const config = { pool: e.pool, ambiente: 'homologacion' as const, url: 'x', certificadoPem: cert.certificadoPem, clavePem: cert.clavePem, servicio: 'wsfe', fetch: fetchFalso };
    const [a, b] = [await obtenerTicket(config), await obtenerTicket({ ...config })];
    expect(a.token).toBe(b.token);
    expect(pedidos).toBe(1);
    // Otro certificado (otro proveedor) no reutiliza ese token.
    const otro = await certificadoDePrueba();
    const c = await obtenerTicket({ ...config, certificadoPem: otro.certificadoPem, clavePem: otro.clavePem });
    expect(c.token).not.toBe(a.token);
    expect(pedidos).toBe(2);
  });

  it('traduce los errores de ARCA: token ya entregado, rechazo y sin conexión', async () => {
    const fallo = (codigo: string, mensaje: string) => (async () => new Response(`<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><soapenv:Fault><faultcode>${codigo}</faultcode><faultstring>${mensaje}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`)) as unknown as typeof fetch;
    const base = { url: 'x', certificadoPem: cert.certificadoPem, clavePem: cert.clavePem, servicio: 'wsfe' };
    await expect(pedirTicket({ ...base, fetch: fallo('ns1:coe.alreadyAuthenticated', 'El CEE ya posee un TA valido para el acceso al WSN solicitado') })).rejects.toMatchObject({ codigo: 'TOKEN_EXISTENTE' });
    await expect(pedirTicket({ ...base, fetch: fallo('ns1:cms.cert.untrusted', 'Certificado no emitido por AC de confianza') })).rejects.toMatchObject({ codigo: 'AUTENTICACION' });
    await expect(pedirTicket({ ...base, fetch: (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch })).rejects.toMatchObject({ codigo: 'SIN_CONEXION' });
  });

  describe('factura electrónica (WSFE)', () => {
    const solicitud = { puntoVenta: 1, tipoComprobante: 6, numero: 8, fecha: '2026-10-05', tipoDocReceptor: 80, nroDocReceptor: '30712345678', condicionIvaReceptor: 1, neto: '1000.00', iva: '210.00', total: '1210.00', alicuotas: [{ codigo: 5, base: '1000.00', importe: '210.00' }] };
    let enviados: string[];
    function emisor(respuestaWsfe: (operacion: string) => string | Error) {
      enviados = [];
      const fetchFalso = (async (url: string, init: RequestInit) => {
        if (url.includes('wsaa')) return new Response(sobreLogin('tok', new Date(Date.now() + 12 * 3_600_000)));
        const operacion = String((init.headers as Record<string, string>).SOAPAction).split('/').pop()!;
        enviados.push(String(init.body));
        const r = respuestaWsfe(operacion);
        if (r instanceof Error) throw r;
        return new Response(r);
      }) as unknown as typeof fetch;
      return new EmisorReal({ cuit: '30712345671', urlWsfe: 'https://arca.test/wsfe', fetch: fetchFalso, wsaa: { pool: e.pool, ambiente: 'homologacion', url: 'https://arca.test/wsaa', certificadoPem: cert.certificadoPem, clavePem: cert.clavePem, servicio: 'wsfe', fetch: fetchFalso } });
    }

    it('pide el CAE con los importes y el desglose de IVA, y lo interpreta', async () => {
      await e.pool.query('DELETE FROM arca_tokens');
      const r = await emisor(() => sobreWsfe('FECAESolicitar', '<FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CAE>70123456789012</CAE><CAEFchVto>20261015</CAEFchVto></FECAEDetResponse></FeDetResp>')).solicitarCae(solicitud);
      expect(r).toEqual({ aprobado: true, cae: '70123456789012', vencimientoCae: '2026-10-15', mensajes: [] });
      const xml = enviados.at(-1)!;
      expect(xml).toContain('<ar:Cuit>30712345671</ar:Cuit>');
      for (const parte of ['<ar:CbteTipo>6</ar:CbteTipo>', '<ar:CbteDesde>8</ar:CbteDesde>', '<ar:CbteFch>20261005</ar:CbteFch>', '<ar:ImpTotal>1210.00</ar:ImpTotal>', '<ar:ImpNeto>1000.00</ar:ImpNeto>', '<ar:ImpIVA>210.00</ar:ImpIVA>', '<ar:DocNro>30712345678</ar:DocNro>', '<ar:CondicionIVAReceptorId>1</ar:CondicionIVAReceptorId>', '<ar:AlicIva><ar:Id>5</ar:Id><ar:BaseImp>1000.00</ar:BaseImp><ar:Importe>210.00</ar:Importe></ar:AlicIva>', '<ar:Token>tok</ar:Token>']) expect(xml).toContain(parte);
    });

    it('lista los puntos de venta habilitados; «Sin resultados» (602) es una lista vacía, no un error de conexión', async () => {
      const dosPuntos = '<ResultGet><PtoVenta><Nro>1</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta><PtoVenta><Nro>2</Nro><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta><PtoVenta><Nro>3</Nro><Bloqueado>S</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet>';
      expect(await emisor(() => sobreWsfe('FEParamGetPtosVenta', dosPuntos)).puntosDeVenta()).toEqual([1, 2]);
      const sinResultados = '<Errors><Err><Code>602</Code><Msg>Sin Resultados: - Metodo FEParamGetPtosVenta</Msg></Err></Errors>';
      expect(await emisor(() => sobreWsfe('FEParamGetPtosVenta', sinResultados)).puntosDeVenta()).toEqual([]);
      const rechazo = '<Errors><Err><Code>600</Code><Msg>ValidacionDeToken: No aparecio CUIT en lista de relaciones</Msg></Err></Errors>';
      await expect(emisor(() => sobreWsfe('FEParamGetPtosVenta', rechazo)).puntosDeVenta()).rejects.toMatchObject({ codigo: 'AUTENTICACION' });
    });

    it('un rechazo no es una excepción: vuelve con los motivos', async () => {
      const r = await emisor(() => sobreWsfe('FECAESolicitar', '<FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10015</Code><Msg>DocNro invalido</Msg></Obs></Observaciones></FECAEDetResponse></FeDetResp><Errors><Err><Code>600</Code><Msg>Sin permisos</Msg></Err></Errors>')).solicitarCae(solicitud);
      expect(r.aprobado).toBe(false);
      expect(r.cae).toBeNull();
      expect(r.mensajes).toEqual(['600: Sin permisos', '10015: DocNro invalido']);
    });

    it('si se corta la comunicación al pedir el CAE, el resultado es incierto', async () => {
      await expect(emisor(() => new Error('socket hang up')).solicitarCae(solicitud)).rejects.toMatchObject({ codigo: 'SIN_CONEXION', resultadoIncierto: true });
    });

    it('consulta el último número, un comprobante existente y el estado de los servidores', async () => {
      const em = emisor((op) =>
        op === 'FECompUltimoAutorizado' ? sobreWsfe(op, '<PtoVta>1</PtoVta><CbteTipo>6</CbteTipo><CbteNro>41</CbteNro>')
        : op === 'FECompConsultar' ? sobreWsfe(op, '<ResultGet><CodAutorizacion>70999999999999</CodAutorizacion><FchVto>20261020</FchVto><CbteFch>20261005</CbteFch><ImpTotal>1210.00</ImpTotal></ResultGet>')
        : sobreWsfe(op, '<AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer>'),
      );
      expect(await em.ultimoAutorizado(1, 6)).toBe(41);
      expect(await em.consultar(1, 6, 41)).toMatchObject({ cae: '70999999999999', vencimientoCae: '2026-10-20', fecha: '2026-10-05' });
      expect((await em.estado()).servidores).toEqual({ app: 'OK', db: 'OK', auth: 'OK' });
      expect(await emisor((op) => sobreWsfe(op, '<Errors><Err><Code>602</Code><Msg>No existe</Msg></Err></Errors>')).consultar(1, 6, 99)).toBeNull();
      await expect(emisor((op) => sobreWsfe(op, '<Errors><Err><Code>600</Code><Msg>Sin permiso</Msg></Err></Errors>')).ultimoAutorizado(1, 6)).rejects.toBeInstanceOf(ErrorArca);
    });
  });
});
