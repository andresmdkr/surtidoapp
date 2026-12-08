import type { RespuestaDelAsistente } from '../../api/asistente';

export type Turno = { tipo: 'pregunta'; texto: string } | { tipo: 'respuesta'; respuesta: RespuestaDelAsistente };

/** Lo que se guarda de la conversación de cada persona en este dispositivo. */
export interface ConversacionGuardada {
  /** Cambia cada vez que se empieza una conversación nueva (para descartar respuestas viejas que lleguen tarde). */
  id: number;
  turnos: Turno[];
  /** Lo que estaba escribiendo y todavía no envió. */
  borrador: string;
  /** Desde cuándo espera una respuesta (ms), si la está esperando. */
  esperandoDesde: number | null;
  /** Último movimiento (ms): pasadas unas horas la conversación se descarta. */
  actualizadaEn: number;
}

const PREFIJO = 'asistente:conversacion:';
const EVENTO = 'asistente-conversacion';
/** Pasado este tiempo sin usarla, la conversación se descarta (no queda eternamente en el dispositivo). */
const VIGENCIA_MS = 12 * 3_600_000;
/** Una respuesta que no llegó en este tiempo se da por perdida (por ejemplo, se cerró la aplicación a mitad de la consulta). */
export const ESPERA_MAXIMA_MS = 90_000;
const MAX_TURNOS = 60;

/** Una conversación nueva y vacía (con el número que la distingue de la anterior). */
export const conversacionNueva = (id: number): ConversacionGuardada => ({ id, turnos: [], borrador: '', esperandoDesde: null, actualizadaEn: Date.now() });

/** La misma conversación, marcada como esperando una respuesta desde ahora. */
export const esperandoRespuesta = (c: ConversacionGuardada): ConversacionGuardada => ({ ...c, esperandoDesde: Date.now() });

const vacia = (): ConversacionGuardada => ({ id: 0, turnos: [], borrador: '', esperandoDesde: null, actualizadaEn: Date.now() });
const clave = (usuarioId: number): string => `${PREFIJO}${usuarioId}`;

/** La conversación guardada de esta persona (o una vacía). Nunca falla: sin almacenamiento o con datos dañados, empieza de cero. */
export function cargarConversacion(usuarioId: number): ConversacionGuardada {
  try {
    const crudo = localStorage.getItem(clave(usuarioId));
    if (!crudo) return vacia();
    const c = JSON.parse(crudo) as Partial<ConversacionGuardada>;
    if (!Array.isArray(c.turnos) || typeof c.actualizadaEn !== 'number' || Date.now() - c.actualizadaEn > VIGENCIA_MS) return vacia();
    const esperando = typeof c.esperandoDesde === 'number' && Date.now() - c.esperandoDesde < ESPERA_MAXIMA_MS ? c.esperandoDesde : null;
    return { id: typeof c.id === 'number' ? c.id : 0, turnos: c.turnos as Turno[], borrador: typeof c.borrador === 'string' ? c.borrador : '', esperandoDesde: esperando, actualizadaEn: c.actualizadaEn };
  } catch {
    return vacia();
  }
}

/** Guarda la conversación y avisa a las pantallas abiertas (por ejemplo, cuando llega una respuesta con otra pantalla abierta). */
export function guardarConversacion(usuarioId: number, c: ConversacionGuardada, avisar = true): void {
  try {
    const recortada: ConversacionGuardada = { ...c, turnos: c.turnos.slice(-MAX_TURNOS), actualizadaEn: Date.now() };
    // Una conversación vacía no se guarda, salvo que ya haya tenido número: hay que recordarlo para descartar las respuestas viejas que lleguen tarde.
    if (recortada.turnos.length === 0 && recortada.borrador === '' && recortada.esperandoDesde === null && recortada.id === 0) localStorage.removeItem(clave(usuarioId));
    else localStorage.setItem(clave(usuarioId), JSON.stringify(recortada));
    if (avisar) window.dispatchEvent(new Event(EVENTO));
  } catch {
    /* sin espacio o sin almacenamiento: la conversación sigue en pantalla, pero no se recuerda */
  }
}

/** Escucha los cambios de la conversación hechos desde cualquier lugar (incluida una respuesta que llega tarde). */
export function alCambiarConversacion(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}

/** Borra las conversaciones guardadas (al cerrar sesión: son datos del negocio y el dispositivo puede ser compartido). */
export function borrarConversaciones(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIJO)) localStorage.removeItem(k);
  } catch {
    /* nada que borrar */
  }
}
