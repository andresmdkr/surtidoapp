import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type TipoNotificacion =
  | 'pedido_nuevo'
  | 'pedido_estado'
  | 'pedido_cancelado'
  | 'pedido_a_revisar'
  | 'pedido_para_preparar'
  | 'pedido_para_repartir'
  | 'pedido_en_camino'
  | 'pedido_proximo'
  | 'pedido_reparto_detenido'
  | 'comercio_asignado'
  | 'stock_bajo'
  | 'pago_registrado'
  | 'pago_anulado'
  | 'deuda_vencida'
  | 'factura_emitida'
  | 'factura_anulada';

export interface Notificacion {
  id: number;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje: string | null;
  link: string | null;
  leida: boolean;
  creadoEn: string;
}

export interface BandejaNotificaciones extends Pagina<Notificacion> {
  noLeidas: number;
}

export interface SuscripcionPushJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export const listarNotificaciones = (f: { pagina?: number; limite?: number; estado?: 'todas' | 'no_leidas' } = {}): Promise<BandejaNotificaciones> => pedir(`/notificaciones${construirConsulta({ ...f })}`);
export const contarNoLeidas = (): Promise<{ noLeidas: number }> => pedir('/notificaciones/contador');
export const marcarLeida = (id: number): Promise<void> => pedir(`/notificaciones/${id}/leer`, { metodo: 'POST', cuerpo: {} });
export const marcarTodasLeidas = (): Promise<{ marcadas: number }> => pedir('/notificaciones/leer-todas', { metodo: 'POST', cuerpo: {} });
export const configuracionPush = (): Promise<{ disponible: boolean; clavePublica: string | null; motivo?: string | null }> => pedir('/notificaciones/push/configuracion');
export const guardarSuscripcionPush = (s: SuscripcionPushJson): Promise<void> => pedir('/notificaciones/push/suscripciones', { metodo: 'POST', cuerpo: s });
export interface ResultadoPruebaPush {
  dispositivos: number;
  enviados: number;
  vencidos: number;
  fallidos: number;
  /** Si falló, el motivo que informó el servicio de avisos (para diagnosticar). */
  detalle: string | null;
}
/** Manda un aviso de prueba a los dispositivos de la propia cuenta. */
export const probarPush = (estilo?: string): Promise<ResultadoPruebaPush> => pedir('/notificaciones/push/prueba', { metodo: 'POST', cuerpo: estilo ? { estilo } : {} });
export const quitarSuscripcionPush = (endpoint: string): Promise<void> => pedir('/notificaciones/push/suscripciones', { metodo: 'DELETE', cuerpo: { endpoint } });

/** Qué datos de la pantalla conviene volver a pedir cuando llega un aviso de cada tipo. */
export const CLAVES_POR_TIPO: Record<TipoNotificacion, string[]> = {
  pedido_nuevo: ['pedidos', 'pedido'],
  pedido_estado: ['pedidos', 'pedido'],
  pedido_cancelado: ['pedidos', 'pedido'],
  pedido_a_revisar: ['pedidos', 'pedido'],
  pedido_para_preparar: ['pedidos', 'pedido'],
  pedido_para_repartir: ['pedidos', 'pedido'],
  pedido_en_camino: ['pedidos', 'pedido'],
  pedido_proximo: ['pedidos', 'pedido'],
  pedido_reparto_detenido: ['pedidos', 'pedido'],
  // Al preventista le cambia la cartera: su inicio (ruta de visitas) y la lista de comercios.
  comercio_asignado: ['preventista', 'comercios'],
  stock_bajo: ['stock', 'productos'],
  pago_registrado: ['cobranzas', 'mi-cuenta', 'comercios'],
  pago_anulado: ['cobranzas', 'mi-cuenta', 'comercios'],
  deuda_vencida: ['cobranzas', 'mi-cuenta'],
  factura_emitida: ['facturas', 'mi-cuenta'],
  factura_anulada: ['facturas', 'mi-cuenta'],
};
