import { XMLParser } from 'fast-xml-parser';
import { obtenerTicket, type ConfigWsaa } from './wsaa.js';
import { ErrorArca, type ComprobanteConsultado, type EmisorArca, type EstadoArca, type ResultadoCae, type SolicitudCae } from './tipos.js';

const NS = 'http://ar.gov.afip.dif.FEV1/';
const analizador = new XMLParser({ removeNSPrefix: true, parseTagValue: false, isArray: (nombre) => ['Obs', 'Err', 'AlicIva'].includes(nombre) });

const escapar = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fechaArca = (iso: string): string => iso.replaceAll('-', '');
const fechaIso = (arca: string): string => `${arca.slice(0, 4)}-${arca.slice(4, 6)}-${arca.slice(6, 8)}`;

/** Normaliza una lista de ARCA (puede venir vacía, con un elemento o con varios) a texto "código: mensaje". */
function mensajes(nodo: unknown, clave: 'Obs' | 'Err'): string[] {
  const lista = (nodo as Record<string, { Code?: string; Msg?: string }[]> | undefined)?.[clave] ?? [];
  return lista.map((m) => `${m.Code ?? ''}: ${m.Msg ?? ''}`.trim());
}

export interface ConfigWsfe {
  wsaa: ConfigWsaa;
  urlWsfe: string;
  cuit: string;
  fetch?: typeof fetch;
}

/**
 * Cliente del web service de factura electrónica de ARCA (WSFE v1). Cada llamada reutiliza el token guardado
 * (ver `obtenerTicket`). Una falla de red se informa como `ErrorArca`; un rechazo del comprobante no es una excepción:
 * vuelve en `ResultadoCae` con `aprobado: false` y los motivos.
 */
export class EmisorReal implements EmisorArca {
  readonly modo = 'real' as const;
  readonly ambiente: 'homologacion' | 'produccion';

  constructor(private readonly config: ConfigWsfe) {
    this.ambiente = config.wsaa.ambiente;
  }

  private async autenticacion(): Promise<string> {
    const { token, sign } = await obtenerTicket(this.config.wsaa);
    return `<ar:Auth><ar:Token>${escapar(token)}</ar:Token><ar:Sign>${escapar(sign)}</ar:Sign><ar:Cuit>${this.config.cuit}</ar:Cuit></ar:Auth>`;
  }

  private async llamar(operacion: string, cuerpo: string, incierto: boolean): Promise<Record<string, unknown>> {
    const sobre = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}"><soap:Body><ar:${operacion}>${cuerpo}</ar:${operacion}></soap:Body></soap:Envelope>`;
    let texto: string;
    try {
      const respuesta = await (this.config.fetch ?? fetch)(this.config.urlWsfe, {
        method: 'POST',
        headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `${NS}${operacion}` },
        body: sobre,
        signal: AbortSignal.timeout(30_000),
      });
      texto = await respuesta.text();
    } catch (error) {
      throw new ErrorArca('SIN_CONEXION', `No se pudo conectar con ARCA: ${(error as Error).message}`, incierto);
    }
    const cuerpoRespuesta = analizador.parse(texto)?.Envelope?.Body as Record<string, unknown> | undefined;
    const resultado = cuerpoRespuesta?.[`${operacion}Response`] as Record<string, unknown> | undefined;
    if (!resultado) {
      const falla = (cuerpoRespuesta?.Fault as { faultstring?: string } | undefined)?.faultstring;
      throw new ErrorArca('RESPUESTA_INVALIDA', `ARCA devolvió una respuesta que no se pudo interpretar${falla ? `: ${falla}` : ''}.`, incierto);
    }
    return resultado[`${operacion}Result`] as Record<string, unknown>;
  }

  async estado(): Promise<EstadoArca> {
    const r = (await this.llamar('FEDummy', '', false)) as { AppServer?: string; DbServer?: string; AuthServer?: string };
    return { modo: 'real', ambiente: this.ambiente, servidores: { app: r.AppServer ?? '?', db: r.DbServer ?? '?', auth: r.AuthServer ?? '?' } };
  }

  async puntosDeVenta(): Promise<number[]> {
    const r = (await this.llamar('FEParamGetPtosVenta', await this.autenticacion(), false)) as { ResultGet?: { PtoVenta?: { Nro?: string; Bloqueado?: string; FchBaja?: string } | { Nro?: string; Bloqueado?: string; FchBaja?: string }[] }; Errors?: unknown };
    const errores = mensajes(r.Errors, 'Err');
    // 602 = «Sin resultados»: la autenticación fue correcta, pero el CUIT no tiene puntos de venta para web services cargados.
    if (errores.length > 0 && errores.every((e) => e.startsWith('602'))) return [];
    if (errores.length > 0) throw new ErrorArca('AUTENTICACION', `ARCA informó: ${errores.join(' · ')}`);
    const lista = r.ResultGet?.PtoVenta ?? [];
    return (Array.isArray(lista) ? lista : [lista]).filter((p) => p.Bloqueado !== 'S' && (!p.FchBaja || p.FchBaja === 'NULL')).map((p) => Number(p.Nro));
  }

  async ultimoAutorizado(puntoVenta: number, tipoComprobante: number): Promise<number> {
    const r = (await this.llamar('FECompUltimoAutorizado', `${await this.autenticacion()}<ar:PtoVta>${puntoVenta}</ar:PtoVta><ar:CbteTipo>${tipoComprobante}</ar:CbteTipo>`, false)) as { CbteNro?: string; Errors?: unknown };
    const errores = mensajes(r.Errors, 'Err');
    if (errores.length > 0) throw new ErrorArca('RESPUESTA_INVALIDA', `ARCA informó: ${errores.join(' · ')}`);
    return Number(r.CbteNro ?? 0);
  }

  async solicitarCae(s: SolicitudCae): Promise<ResultadoCae> {
    const alicuotas = s.alicuotas.map((a) => `<ar:AlicIva><ar:Id>${a.codigo}</ar:Id><ar:BaseImp>${a.base}</ar:BaseImp><ar:Importe>${a.importe}</ar:Importe></ar:AlicIva>`).join('');
    const detalle =
      `<ar:Concepto>1</ar:Concepto><ar:DocTipo>${s.tipoDocReceptor}</ar:DocTipo><ar:DocNro>${s.nroDocReceptor}</ar:DocNro>` +
      `<ar:CbteDesde>${s.numero}</ar:CbteDesde><ar:CbteHasta>${s.numero}</ar:CbteHasta><ar:CbteFch>${fechaArca(s.fecha)}</ar:CbteFch>` +
      `<ar:ImpTotal>${s.total}</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>${s.neto}</ar:ImpNeto><ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>${s.iva}</ar:ImpIVA>` +
      `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${s.condicionIvaReceptor}</ar:CondicionIVAReceptorId>` +
      (s.comprobanteAsociado
        ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${s.comprobanteAsociado.tipoComprobante}</ar:Tipo><ar:PtoVta>${s.comprobanteAsociado.puntoVenta}</ar:PtoVta><ar:Nro>${s.comprobanteAsociado.numero}</ar:Nro><ar:Cuit>${s.comprobanteAsociado.cuit}</ar:Cuit></ar:CbteAsoc></ar:CbtesAsoc>`
        : '') +
      (alicuotas ? `<ar:Iva>${alicuotas}</ar:Iva>` : '');
    const cuerpo =
      `${await this.autenticacion()}<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${s.puntoVenta}</ar:PtoVta><ar:CbteTipo>${s.tipoComprobante}</ar:CbteTipo></ar:FeCabReq>` +
      `<ar:FeDetReq><ar:FECAEDetRequest>${detalle}</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>`;

    // A partir de acá, si se corta la comunicación no sabemos si ARCA llegó a registrar el comprobante.
    const r = (await this.llamar('FECAESolicitar', cuerpo, true)) as {
      FeCabResp?: { Resultado?: string };
      FeDetResp?: { FECAEDetResponse?: { CAE?: string; CAEFchVto?: string; Resultado?: string; Observaciones?: unknown } };
      Errors?: unknown;
    };
    const det = r.FeDetResp?.FECAEDetResponse;
    const textos = [...mensajes(r.Errors, 'Err'), ...mensajes(det?.Observaciones, 'Obs')];
    const aprobado = (det?.Resultado ?? r.FeCabResp?.Resultado) === 'A' && Boolean(det?.CAE);
    return { aprobado, cae: aprobado ? (det!.CAE ?? null) : null, vencimientoCae: aprobado && det?.CAEFchVto ? fechaIso(det.CAEFchVto) : null, mensajes: textos };
  }

  async consultar(puntoVenta: number, tipoComprobante: number, numero: number): Promise<ComprobanteConsultado | null> {
    const cuerpo = `${await this.autenticacion()}<ar:FeCompConsReq><ar:CbteTipo>${tipoComprobante}</ar:CbteTipo><ar:CbteNro>${numero}</ar:CbteNro><ar:PtoVta>${puntoVenta}</ar:PtoVta></ar:FeCompConsReq>`;
    const r = (await this.llamar('FECompConsultar', cuerpo, false)) as { ResultGet?: { CodAutorizacion?: string; FchVto?: string; CbteFch?: string; ImpTotal?: string } };
    const d = r.ResultGet;
    if (!d?.CodAutorizacion) return null; // ARCA responde con un error (602) si el comprobante no existe
    return { cae: d.CodAutorizacion, vencimientoCae: d.FchVto ? fechaIso(d.FchVto) : '', fecha: d.CbteFch ? fechaIso(d.CbteFch) : '', total: d.ImpTotal ?? '0' };
  }
}
