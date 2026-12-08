/**
 * Cómo se ve cada tipo de aviso: un ejemplo de cada uno para mandarlo como prueba desde Configuración. El estilo (que elige el
 * ícono, la vibración y el botón de la notificación) coincide con el que usa el service worker en `frontend/public/sw.js`.
 */
export interface MuestraDeAviso {
  /** Cómo se llama en el menú de pruebas. */
  nombre: string;
  titulo: string;
  mensaje: string;
  link: string;
}

export const MUESTRAS_DE_AVISOS = {
  prueba: { nombre: 'Aviso de prueba', titulo: 'Aviso de prueba', mensaje: 'Si ves esto con la app cerrada, los avisos funcionan en este dispositivo.', link: '/configuracion' },
  pedido_nuevo: { nombre: 'Pedido nuevo (distribuidora)', titulo: 'Pedido nuevo #1642', mensaje: 'Maxikiosco El Parral · $119.100', link: '/pedidos' },
  pedido_confirmado: { nombre: 'Pedido confirmado (comercio)', titulo: 'Confirmamos tu pedido #1642', mensaje: 'Te lo entregamos el martes 13/10/2026.', link: '/pedidos' },
  pedido_revisar: { nombre: 'Pedido en revisión (comercio)', titulo: 'Estamos revisando tu pedido #1642', mensaje: 'Hay algo para resolver antes de confirmarlo. La distribuidora se va a comunicar con vos.', link: '/pedidos' },
  pedido_a_revisar: { nombre: 'Pedido a revisar (distribuidora)', titulo: 'Pedido #1642 a revisar', mensaje: 'Faltan 4 de Coca-Cola 2,25 L.', link: '/pedidos' },
  pedido_para_preparar: { nombre: 'Para preparar (depósito)', titulo: 'Pedido #1642 para preparar', mensaje: 'Maxikiosco El Parral · 5 productos.', link: '/pedidos' },
  pedido_preparado: { nombre: 'Pedido preparado (comercio)', titulo: 'Tu pedido #1642 está preparado', mensaje: 'Sale en el próximo reparto.', link: '/pedidos' },
  pedido_para_repartir: { nombre: 'Para repartir (repartidor)', titulo: 'Pedido #1642 para repartir', mensaje: 'Maxikiosco El Parral · Av. Ignacio de la Roza 480 Este.', link: '/pedidos' },
  pedido_en_camino: { nombre: 'Tu pedido va en camino', titulo: 'Tu pedido #1642 va en camino', mensaje: 'Estás en la parada 3: el repartidor ya salió.', link: '/pedidos' },
  pedido_proximo: { nombre: 'Tu pedido está por llegar', titulo: 'Tu pedido #1642 está por llegar', mensaje: 'Es la próxima parada del repartidor: tené a mano el pago.', link: '/pedidos' },
  pedido_reparto_detenido: { nombre: 'Reparto en pausa', titulo: 'El reparto se pausó', mensaje: 'Avisamos cuando el repartidor retome el recorrido.', link: '/pedidos' },
  pedido_entregado: { nombre: 'Pedido entregado (comercio)', titulo: 'Entregamos tu pedido #1642', mensaje: 'Total: $119.100.', link: '/pedidos' },
  pedido_cancelado: { nombre: 'Pedido cancelado', titulo: 'Cancelamos tu pedido #1642', mensaje: 'Motivo: no hay stock suficiente.', link: '/pedidos' },
  stock_bajo: { nombre: 'Stock bajo', titulo: 'Stock bajo: Coca-Cola 2,25 L', mensaje: 'Quedan 6 unidades (el mínimo es 20).', link: '/stock' },
  pago_registrado: { nombre: 'Pago registrado', titulo: 'Pago registrado de Maxikiosco El Parral', mensaje: '$50.000 · efectivo · cobró Diego Aguirre.', link: '/cobranzas' },
  pago_anulado: { nombre: 'Pago anulado', titulo: 'Anulamos un pago de $50.000', mensaje: 'Motivo: se cargó al comercio equivocado.', link: '/cobranzas' },
  deuda_vencida: { nombre: 'Deuda vencida', titulo: 'Tenés una deuda vencida', mensaje: 'Son $119.100: comunicate con la distribuidora para regularizarla.', link: '/cuenta' },
  factura_emitida: { nombre: 'Factura emitida', titulo: 'Emitimos tu factura A 0003-00000012', mensaje: 'Pedido #1642 · $119.100. Podés descargarla desde Mi cuenta.', link: '/cuenta' },
  factura_anulada: { nombre: 'Factura anulada', titulo: 'Anulamos tu factura A 0003-00000012', mensaje: 'Emitimos la nota de crédito 0003-00000003; podés verla en Mi cuenta.', link: '/cuenta' },
} as const satisfies Record<string, MuestraDeAviso>;

export type EstiloDeAviso = keyof typeof MUESTRAS_DE_AVISOS;
export const ESTILOS_DE_AVISO = Object.keys(MUESTRAS_DE_AVISOS) as [EstiloDeAviso, ...EstiloDeAviso[]];
