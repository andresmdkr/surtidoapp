import { z } from 'zod';
import { esquemaDinero, esquemaFecha, esquemaIdNumerico, esquemaPaginacion, vacioANulo } from '../../utilidades/esquemas.js';

export const MEDIOS_PAGO = ['efectivo', 'transferencia', 'mercado_pago', 'otro'] as const;
export type MedioPago = (typeof MEDIOS_PAGO)[number];

export const ETIQUETA_MEDIO: Record<MedioPago, string> = { efectivo: 'efectivo', transferencia: 'transferencia', mercado_pago: 'Mercado Pago', otro: 'otro' };

export const esquemaRegistrarPago = z.object({
  /** Obligatorio para el personal; un comercio no registra pagos. */
  comercioId: esquemaIdNumerico,
  monto: esquemaDinero.refine((m) => Number(m) > 0, 'El monto tiene que ser mayor a cero'),
  medio: z.enum(MEDIOS_PAGO, { errorMap: () => ({ message: 'Elegí cómo pagó: efectivo, transferencia, Mercado Pago u otro' }) }),
  referencia: z.preprocess(vacioANulo, z.string().trim().max(100, 'La referencia es demasiado larga').nullable().optional()),
  /** Identifica este envío: reintentarlo con la misma clave devuelve el mismo pago. */
  claveIdempotencia: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/, 'La clave no es válida').optional(),
});

export const esquemaAnularPago = z.object({
  motivo: z.string({ required_error: 'Indicá el motivo de la anulación' }).trim().min(3, 'Indicá el motivo de la anulación').max(300, 'El motivo es demasiado largo'),
});

export const esquemaFiltrosPagos = esquemaPaginacion.extend({
  comercioId: esquemaIdNumerico.optional(),
  medio: z.enum(MEDIOS_PAGO).optional(),
  desde: esquemaFecha.optional(),
  hasta: esquemaFecha.optional(),
  /** Por defecto se listan todos, anulados incluidos (con su marca). */
  anulados: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const esquemaFiltrosDeudores = esquemaPaginacion.extend({
  vencidos: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** Qué comercios listar: con deuda (por defecto), con deuda vencida, con saldo a favor, al día (saldo cero) o todos. */
  estado: z.enum(['deuda', 'vencidos', 'a_favor', 'al_dia', 'todos']).optional(),
  buscar: z.string().trim().max(100).optional(),
});

export const esquemaFiltrosMovimientos = esquemaPaginacion;

export type DatosRegistrarPago = z.infer<typeof esquemaRegistrarPago>;
export type FiltrosPagos = z.infer<typeof esquemaFiltrosPagos>;
export type FiltrosDeudores = z.infer<typeof esquemaFiltrosDeudores>;
