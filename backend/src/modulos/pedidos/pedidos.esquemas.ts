import { z } from 'zod';
import { CODIGOS_CANCELACION, ESTADOS_PEDIDO } from '../../dominio/pedidos.js';
import { esquemaDinero, esquemaFecha, esquemaIdNumerico, esquemaPaginacion, vacioANulo } from '../../utilidades/esquemas.js';

export const MAX_LINEAS = 100;
export const MAX_CANTIDAD = 9999;

const linea = z.object({
  productoId: esquemaIdNumerico,
  cantidad: z.number({ invalid_type_error: 'La cantidad tiene que ser un número' }).int('La cantidad tiene que ser un número entero').min(1, 'La cantidad mínima es 1').max(MAX_CANTIDAD, `La cantidad máxima por producto es ${MAX_CANTIDAD}`),
  /** Precio con IVA que la persona vio al armar el pedido. Si cambió, se avisa antes de enviarlo. */
  precioEsperado: esquemaDinero.optional(),
});

export const esquemaCrearPedido = z.object({
  /** Solo lo usa el personal de la distribuidora al cargar un pedido a nombre de un comercio. */
  comercioId: esquemaIdNumerico.optional(),
  lineas: z
    .array(linea, { required_error: 'El pedido necesita al menos un producto' })
    .min(1, 'El pedido necesita al menos un producto')
    .max(MAX_LINEAS, `Un pedido puede tener hasta ${MAX_LINEAS} productos distintos`),
  observaciones: z.preprocess(vacioANulo, z.string().trim().max(500, 'Las observaciones son demasiado largas').nullable().optional()),
  /** Identifica este envío: reintentarlo con la misma clave devuelve el mismo pedido. */
  claveIdempotencia: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/, 'La clave no es válida').optional(),
});

/** De qué comercio repetir el último pedido (solo el personal: el comercio repite el suyo). */
export const esquemaComercioARepetir = z.object({ comercioId: esquemaIdNumerico.optional() });

export const esquemaCancelarPedido = z.object({
  /** Motivo elegido de la lista (el personal). Si no hay ni código ni texto, se usa uno por defecto. */
  codigo: z.enum(CODIGOS_CANCELACION).optional(),
  /** Mensaje propio: reemplaza al texto estándar del motivo y es lo que ve el comercio. */
  motivo: z.preprocess(vacioANulo, z.string().trim().max(300, 'El motivo es demasiado largo').nullable().optional()),
});

export const esquemaFiltrosPedidos = esquemaPaginacion.extend({
  estado: z
    .string()
    .transform((s) => s.split(',').map((e) => e.trim()).filter(Boolean))
    .pipe(z.array(z.enum(ESTADOS_PEDIDO)).min(1))
    .optional(),
  comercioId: esquemaIdNumerico.optional(),
  zonaId: esquemaIdNumerico.optional(),
  /** Fecha de entrega exacta. */
  entrega: esquemaFecha.optional(),
  desde: esquemaFecha.optional(),
  hasta: esquemaFecha.optional(),
  buscar: z.string().trim().max(100).optional(),
});

export type DatosCrearPedido = z.infer<typeof esquemaCrearPedido>;
export type FiltrosPedidos = z.infer<typeof esquemaFiltrosPedidos>;
