import { z } from 'zod';
import { esquemaDinero, esquemaIdNumerico, vacioANulo } from '../../utilidades/esquemas.js';

const fecha = z.string({ required_error: 'La fecha es obligatoria' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha no es válida (aaaa-mm-dd)');

const titulo = z.preprocess(vacioANulo, z.string().trim().max(80, 'El nombre es muy largo (máximo 80 letras)').nullable());

export const esquemaCrearPromocion = z
  .object({
    productoId: esquemaIdNumerico,
    /** Nombre con el que el comercio ve la oferta (si no, el del producto). */
    titulo: titulo.optional(),
    /** Precio de oferta, IVA incluido: tiene que ser menor al precio normal. */
    precioPromocional: esquemaDinero.refine((p) => Number(p) > 0, 'El precio de oferta tiene que ser mayor a cero'),
    desde: fecha,
    hasta: fecha,
  })
  .strict()
  .refine((d) => d.hasta >= d.desde, { message: 'La oferta no puede terminar antes de empezar', path: ['hasta'] });

export const esquemaEditarPromocion = z
  .object({
    precioPromocional: esquemaDinero.refine((p) => Number(p) > 0, 'El precio de oferta tiene que ser mayor a cero').optional(),
    desde: fecha.optional(),
    hasta: fecha.optional(),
    activa: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para cambiar');

/** Porcentaje de descuento (se admiten decimales, por ejemplo 12,5). */
const descuento = z.coerce.number({ invalid_type_error: 'El descuento tiene que ser un número' }).min(1, 'El descuento mínimo es 1%').max(95, 'El descuento máximo es 95%');

/** Varios productos con el mismo descuento (cada uno con su propio precio de oferta, redondeado al peso). */
export const esquemaCrearLote = z
  .object({
    productoIds: z.array(esquemaIdNumerico).min(1, 'Elegí al menos un producto').max(200, 'Son demasiados productos juntos (máximo 200)'),
    descuento,
    titulo: titulo.optional(),
    desde: fecha,
    hasta: fecha,
  })
  .strict()
  .refine((d) => d.hasta >= d.desde, { message: 'La oferta no puede terminar antes de empezar', path: ['hasta'] });

export const esquemaEditarLote = z
  .object({ titulo: titulo.optional(), descuento: descuento.optional(), desde: fecha.optional(), hasta: fecha.optional(), activa: z.boolean().optional() })
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para cambiar');

export const esquemaParametroLote = z.object({ lote: z.string().uuid('El identificador de la promoción no es válido') });

export type DatosCrearLote = z.infer<typeof esquemaCrearLote>;
export type DatosEditarLote = z.infer<typeof esquemaEditarLote>;
export type DatosCrearPromocion = z.infer<typeof esquemaCrearPromocion>;
export type DatosEditarPromocion = z.infer<typeof esquemaEditarPromocion>;
