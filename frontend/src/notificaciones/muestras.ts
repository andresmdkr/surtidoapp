/** Los tipos de aviso que se pueden probar desde Configuración (los mismos estilos que conoce el servidor y el service worker). */
export interface MuestraDeAviso {
  estilo: string;
  nombre: string;
  emoji: string;
}

export const MUESTRAS_PARA_EL_COMERCIO: MuestraDeAviso[] = [
  { estilo: 'pedido_confirmado', nombre: 'Pedido confirmado', emoji: '✅' },
  { estilo: 'pedido_revisar', nombre: 'Pedido en revisión', emoji: '⚠️' },
  { estilo: 'pedido_preparado', nombre: 'Pedido preparado', emoji: '📦' },
  { estilo: 'pedido_en_camino', nombre: 'Va en camino', emoji: '🚚' },
  { estilo: 'pedido_proximo', nombre: 'Está por llegar', emoji: '📍' },
  { estilo: 'pedido_reparto_detenido', nombre: 'Reparto en pausa', emoji: '⏸️' },
  { estilo: 'pedido_entregado', nombre: 'Pedido entregado', emoji: '🎉' },
  { estilo: 'pedido_cancelado', nombre: 'Pedido cancelado', emoji: '❌' },
  { estilo: 'factura_emitida', nombre: 'Factura emitida', emoji: '🧾' },
  { estilo: 'factura_anulada', nombre: 'Factura anulada', emoji: '🚫' },
  { estilo: 'deuda_vencida', nombre: 'Deuda vencida', emoji: '⏰' },
];

export const MUESTRAS_PARA_LA_DISTRIBUIDORA: MuestraDeAviso[] = [
  { estilo: 'pedido_nuevo', nombre: 'Pedido nuevo', emoji: '🛒' },
  { estilo: 'pedido_a_revisar', nombre: 'Pedido a revisar', emoji: '⚠️' },
  { estilo: 'pedido_para_preparar', nombre: 'Para preparar', emoji: '📦' },
  { estilo: 'pedido_para_repartir', nombre: 'Para repartir', emoji: '🚚' },
  { estilo: 'stock_bajo', nombre: 'Stock bajo', emoji: '📉' },
  { estilo: 'pago_registrado', nombre: 'Pago registrado', emoji: '💰' },
  { estilo: 'pago_anulado', nombre: 'Pago anulado', emoji: '↩️' },
];
