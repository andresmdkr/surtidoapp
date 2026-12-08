import { z } from 'zod';
import { MOTIVOS_AUTORIZABLES } from '../../dominio/pedidos.js';
import { esquemaFecha, esquemaIdNumerico, vacioANulo } from '../../utilidades/esquemas.js';
import { MAX_CANTIDAD } from './pedidos.esquemas.js';

export const esquemaConfirmarPedido = z.object({
  /**
   * Cambia cantidades antes de validar (por ejemplo, entregar solo lo que hay en stock). Una cantidad 0 saca
   * la línea del pedido.
   */
  ajustes: z
    .array(z.object({ lineaId: esquemaIdNumerico, cantidad: z.number().int('La cantidad tiene que ser un número entero').min(0).max(MAX_CANTIDAD) }))
    .max(100)
    .optional(),
  /** Controles que el personal decide pasar por alto (queda registrado en el historial y la auditoría). */
  autorizar: z.array(z.enum(MOTIVOS_AUTORIZABLES)).max(MOTIVOS_AUTORIZABLES.length).optional(),
  /** Vuelve a calcular las líneas con los precios vigentes del catálogo. */
  actualizarPrecios: z.boolean().optional(),
  comentario: z.preprocess(vacioANulo, z.string().trim().max(300, 'El comentario es demasiado largo').nullable().optional()),
});

/** El depósito cuenta lo que hay y avisa que no alcanza para un pedido confirmado. */
export const esquemaProblemaDeDeposito = z.object({
  lineas: z
    .array(z.object({ lineaId: esquemaIdNumerico, stockContado: z.number().int('La cantidad tiene que ser un número entero').min(0).max(MAX_CANTIDAD) }))
    .min(1, 'Indicá al menos un producto')
    .max(100),
  nota: z.preprocess(vacioANulo, z.string().trim().max(300, 'La nota es demasiado larga').nullable().optional()),
});

export const esquemaEditarPedido = z
  .object({
    fechaEntrega: esquemaFecha.nullable(),
    observaciones: z.preprocess(vacioANulo, z.string().trim().max(500, 'Las observaciones son demasiado largas').nullable()),
  })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para modificar');

export type OpcionesConfirmar = z.infer<typeof esquemaConfirmarPedido>;
export type DatosProblemaDeDeposito = z.infer<typeof esquemaProblemaDeDeposito>;
export type DatosEditarPedido = z.infer<typeof esquemaEditarPedido>;
