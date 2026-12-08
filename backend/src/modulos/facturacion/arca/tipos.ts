/** Datos que ARCA necesita para autorizar un comprobante (importes en pesos con 2 decimales). */
export interface SolicitudCae {
  puntoVenta: number;
  /** Código de comprobante de ARCA (1 = Factura A, 6 = B, 11 = C). */
  tipoComprobante: number;
  numero: number;
  /** Fecha del comprobante, aaaa-mm-dd. */
  fecha: string;
  /** 80 = CUIT, 99 = consumidor final sin identificar. */
  tipoDocReceptor: number;
  nroDocReceptor: string;
  condicionIvaReceptor: number;
  neto: string;
  iva: string;
  total: string;
  /** Desglose por alícuota (vacío en factura C). */
  alicuotas: { codigo: number; base: string; importe: string }[];
  /** Solo en una nota de crédito: la factura que anula. */
  comprobanteAsociado?: { tipoComprobante: number; puntoVenta: number; numero: number; cuit: string };
}

export interface ResultadoCae {
  aprobado: boolean;
  cae: string | null;
  /** aaaa-mm-dd */
  vencimientoCae: string | null;
  /** Observaciones y errores que informó ARCA, ya como texto. */
  mensajes: string[];
}

export interface ComprobanteConsultado {
  cae: string;
  vencimientoCae: string;
  fecha: string;
  total: string;
}

export interface EstadoArca {
  /** `simulado` = no se conecta a ARCA; `real` = web services de ARCA. */
  modo: 'simulado' | 'real';
  ambiente: 'simulado' | 'homologacion' | 'produccion';
  /** Estado de los servidores de ARCA (solo en modo real). */
  servidores: { app: string; db: string; auth: string } | null;
}

/** Quien autoriza los comprobantes: ARCA de verdad o un reemplazo para desarrollo. */
export interface EmisorArca {
  readonly modo: 'simulado' | 'real';
  readonly ambiente: 'simulado' | 'homologacion' | 'produccion';
  estado(): Promise<EstadoArca>;
  /** Último número autorizado por ARCA para ese punto de venta y tipo (la fuente de verdad de la numeración). */
  ultimoAutorizado(puntoVenta: number, tipoComprobante: number): Promise<number>;
  solicitarCae(solicitud: SolicitudCae): Promise<ResultadoCae>;
  /**
   * Puntos de venta habilitados para facturar con web service. Si la distribuidora todavía no delegó el servicio
   * al proveedor (o no autorizó el punto de venta), ARCA responde con un error y se informa como `ErrorArca`.
   */
  puntosDeVenta(): Promise<number[]>;
  /** Busca un comprobante ya autorizado (para recuperarse si se cortó la respuesta). null si no existe. */
  consultar(puntoVenta: number, tipoComprobante: number, numero: number): Promise<ComprobanteConsultado | null>;
}

/** Falla de comunicación o de autenticación con ARCA (distinta de un rechazo del comprobante). */
export class ErrorArca extends Error {
  constructor(
    readonly codigo: 'SIN_CONEXION' | 'TOKEN_EXISTENTE' | 'AUTENTICACION' | 'RESPUESTA_INVALIDA' | 'CONFIGURACION',
    mensaje: string,
    /** true si no se sabe si ARCA llegó a registrar el comprobante. */
    readonly resultadoIncierto = false,
  ) {
    super(mensaje);
    this.name = 'ErrorArca';
  }
}
