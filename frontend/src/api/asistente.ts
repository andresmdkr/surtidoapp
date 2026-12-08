import { pedir } from './cliente';

export interface TurnoDelHistorial {
  rol: 'usuario' | 'asistente';
  texto: string;
}

export interface RespuestaDelAsistente {
  mensaje: string;
  tabla: { titulo: string | null; columnas: string[]; filas: { celdas: string[]; comercioId: number | null }[] } | null;
  /** Preguntas que podrían interesar a continuación. */
  seguimientos: string[];
  /** Qué consultas hizo para responder. */
  consultadas: string[];
}

export const obtenerCapacidadesDelAsistente = (): Promise<{ disponible: boolean }> => pedir('/asistente/capacidades');
export const preguntarAlAsistente = (pregunta: string, historial: TurnoDelHistorial[]): Promise<RespuestaDelAsistente> => pedir('/asistente/preguntar', { metodo: 'POST', cuerpo: { pregunta, historial } });

export type AccionDelResumen = { tipo: 'mensaje'; motivo: 'cobranza' | 'reactivacion'; comercioId: number; nombre: string } | { tipo: 'ir'; ruta: string; texto: string } | null;

export interface PrioridadDelDia {
  id: string;
  tipo: 'cobro' | 'inactivo' | 'stock' | 'pedidos' | 'ventas';
  texto: string;
  detalle: string;
  accion: AccionDelResumen;
}

export interface ResumenDelDia {
  fecha: string;
  resumen: string;
  prioridades: PrioridadDelDia[];
  /** `ia`: lo redactó el asistente; `reglas`: se armó solo con los datos. */
  redactadoPor: 'ia' | 'reglas';
}

export interface MensajeParaComercio {
  mensaje: string;
  telefono: string | null;
  comercio: { id: number; nombre: string };
}

export const obtenerResumenDelDia = (actualizar = false): Promise<ResumenDelDia> => pedir(`/asistente/resumen-del-dia${actualizar ? '?actualizar=1' : ''}`);
export const redactarMensajeParaComercio = (comercioId: number, motivo: 'cobranza' | 'reactivacion', tono: 'cordial' | 'firme'): Promise<MensajeParaComercio> =>
  pedir('/asistente/mensaje', { metodo: 'POST', cuerpo: { comercioId, motivo, tono } });
