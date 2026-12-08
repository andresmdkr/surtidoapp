import { calcularLinea, type LineaCalculada } from './iva.js';
import type { Rol } from '../seguridad/permisos.js';

export const ESTADOS_PEDIDO = ['pendiente', 'revisar', 'confirmado', 'preparado', 'entregado', 'cancelado'] as const;
export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];

/** Pedidos "en curso": todavía no se entregaron ni se cancelaron. */
export const ESTADOS_EN_CURSO: readonly EstadoPedido[] = ['pendiente', 'revisar', 'confirmado', 'preparado'];

/** Estados en los que el pedido tiene stock reservado. */
export const ESTADOS_CON_RESERVA: readonly EstadoPedido[] = ['confirmado', 'preparado'];

export interface EntradaLinea {
  /** Precio por unidad de venta, IVA incluido, en centavos. */
  precioCent: number;
  cantidad: number;
  alicuotaIva: number;
}

export interface TotalesPedido {
  lineas: LineaCalculada[];
  /** Todos los importes en centavos. */
  neto: number;
  iva: number;
  total: number;
}

/** Calcula cada línea y los totales del pedido; neto + IVA siempre da exactamente el total. */
export function calcularTotales(entradas: readonly EntradaLinea[]): TotalesPedido {
  const lineas = entradas.map((e) => calcularLinea(e.precioCent, e.cantidad, e.alicuotaIva));
  const neto = lineas.reduce((suma, l) => suma + l.subtotalNeto, 0);
  const iva = lineas.reduce((suma, l) => suma + l.subtotalIva, 0);
  return { lineas, neto, iva, total: neto + iva };
}

/**
 * ¿Quién puede cancelar un pedido en cada estado?
 * - El comercio, mientras no esté confirmado (no hay stock reservado).
 * - El personal de la distribuidora, hasta antes de entregarlo (si estaba confirmado o preparado, se libera la reserva).
 * - Un pedido entregado no se cancela: requeriría una nota de crédito (etapa de facturación).
 * - El repartidor no cancela.
 */
export function puedeCancelar(rol: Rol, estado: EstadoPedido): boolean {
  if (rol === 'repartidor') return false;
  if (estado === 'pendiente' || estado === 'revisar') return true;
  // Un pedido ya confirmado solo lo cancela la distribuidora (no el comercio ni el preventista que lo cargó).
  return rol !== 'comercio' && rol !== 'preventista' && (estado === 'confirmado' || estado === 'preparado');
}

/**
 * Motivos para cancelar un pedido, con el texto que le llega al comercio. El personal elige uno (o escribe su propio
 * mensaje) y el comercio recibe una notificación y un email con la razón.
 */
export const MOTIVOS_CANCELACION = {
  sin_stock: 'No tenemos stock de los productos pedidos.',
  limite_credito: 'El pedido supera tu límite de crédito.',
  deuda_vencida: 'Tenés una deuda vencida pendiente de pago.',
  duplicado: 'El pedido estaba duplicado.',
  fuera_de_zona: 'No llegamos a tu zona o al día de reparto elegido.',
  pedido_del_comercio: 'Lo cancelamos a pedido tuyo.',
  otro: 'Cancelamos el pedido.',
} as const;
export type CodigoCancelacion = keyof typeof MOTIVOS_CANCELACION;
export const CODIGOS_CANCELACION = Object.keys(MOTIVOS_CANCELACION) as [CodigoCancelacion, ...CodigoCancelacion[]];

/** Controles que el personal puede autorizar a mano cuando el pedido quedó en revisión. */
export const MOTIVOS_AUTORIZABLES = ['limite_credito', 'deuda_vencida'] as const;
export type MotivoAutorizable = (typeof MOTIVOS_AUTORIZABLES)[number];

export interface EvaluacionCredito {
  /** Lo que el comercio le debería a la distribuidora si se confirma este pedido. */
  exposicion: number;
  excede: boolean;
}

/**
 * Evalúa el límite de crédito. La exposición suma lo que ya debe (saldo), lo ya comprometido en pedidos
 * confirmados o preparados que todavía no se entregaron, y el pedido nuevo. `limite` null = sin tope;
 * un límite de 0 (solo contado) se "excede" con cualquier pedido, por eso queda para revisión manual.
 */
export function evaluarCredito(datos: { saldo: number; comprometido: number; total: number; limite: number | null }): EvaluacionCredito {
  const exposicion = datos.saldo + datos.comprometido + datos.total;
  return { exposicion, excede: datos.limite !== null && exposicion > datos.limite };
}
