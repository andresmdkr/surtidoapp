import { z } from 'zod';
import { esquemaDinero, esquemaIdNumerico, esquemaPaginacion, vacioANulo } from '../../utilidades/esquemas.js';

export const UNIDADES_VENTA = ['unidad', 'caja', 'bulto', 'pack', 'display'] as const;
/** Alícuotas de IVA vigentes en Argentina. */
export const ALICUOTAS_IVA = [0, 2.5, 5, 10.5, 21, 27] as const;

const nombre = z.string({ required_error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre es muy corto').max(100, 'El nombre es muy largo');
const codigo = z.preprocess(vacioANulo, z.string().trim().max(40, 'El código es muy largo').nullable().optional());
const descripcion = z.preprocess(vacioANulo, z.string().trim().max(1000, 'La descripción es muy larga').nullable().optional());
const categoriaId = z.preprocess(vacioANulo, esquemaIdNumerico.nullable().optional());
const precio = esquemaDinero.refine((p) => Number(p) > 0, 'El precio tiene que ser mayor a cero');
const alicuotaIva = z.coerce.number().refine((v) => (ALICUOTAS_IVA as readonly number[]).includes(v), 'Alícuota de IVA no válida');
const unidadesPorBulto = z.coerce.number().int('Tiene que ser un número entero').min(1, 'Tiene que ser al menos 1').max(10_000);
const entero = (max = 1_000_000) => z.coerce.number().int('Tiene que ser un número entero').min(0, 'No puede ser negativo').max(max);

/** Etiquetas del producto (se reemplazan por esta lista). */
const etiquetaIds = z.array(esquemaIdNumerico).max(30, 'Son demasiadas etiquetas (máximo 30)');

export const esquemaCrearProducto = z.object({
  nombre,
  codigo,
  descripcion,
  categoriaId,
  unidadVenta: z.enum(UNIDADES_VENTA).default('unidad'),
  unidadesPorBulto: unidadesPorBulto.default(1),
  /** Precio por unidad de venta, IVA incluido. */
  precio,
  alicuotaIva: alicuotaIva.default(21),
  /** Si es mayor a cero, se registra un movimiento de ingreso "Stock inicial". */
  stockInicial: entero().default(0),
  stockMinimo: entero().default(0),
  etiquetaIds: etiquetaIds.optional(),
});

export const esquemaEditarProducto = z
  .object({
    nombre,
    codigo,
    descripcion,
    categoriaId,
    unidadVenta: z.enum(UNIDADES_VENTA),
    unidadesPorBulto,
    precio,
    alicuotaIva,
    stockMinimo: entero(),
    activo: z.boolean(),
    etiquetaIds,
  })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para modificar');

/** Cambio de precio de varios productos a la vez (el precio nuevo ya viene calculado y revisado por el administrador). */
export const MAX_CAMBIOS_DE_PRECIO = 1000;
export const esquemaActualizarPrecios = z
  .object({
    cambios: z
      .array(z.object({ productoId: esquemaIdNumerico, precio }).strict(), { required_error: 'Elegí al menos un producto' })
      .min(1, 'Elegí al menos un producto')
      .max(MAX_CAMBIOS_DE_PRECIO, `Se pueden cambiar hasta ${MAX_CAMBIOS_DE_PRECIO} productos por vez`),
    /** Texto libre que queda en la auditoría (por ejemplo, «Aumento 10 % · redondeo a $100»). */
    descripcion: z.preprocess(vacioANulo, z.string().trim().max(200, 'La descripción es muy larga').nullable().optional()),
  })
  .strict()
  .refine((d) => new Set(d.cambios.map((x) => x.productoId)).size === d.cambios.length, { message: 'Hay productos repetidos en la lista', path: ['cambios'] });

const booleano = z.enum(['true', 'false']).transform((v) => v === 'true');

export const esquemaFiltrosProductos = esquemaPaginacion.extend({
  buscar: z.string().trim().max(100).optional(),
  categoriaId: esquemaIdNumerico.optional(),
  /** Solo los productos que tienen esta etiqueta. */
  etiquetaId: esquemaIdNumerico.optional(),
  estado: z.enum(['activos', 'inactivos', 'todos']).default('activos'),
  bajoStock: booleano.optional(),
  orden: z.enum(['nombre', 'precio', 'stock', 'actualizado']).default('nombre'),
  direccion: z.enum(['asc', 'desc']).default('asc'),
});

export const esquemaFiltrosCatalogo = esquemaPaginacion.extend({
  limite: z.coerce.number().int().min(1).max(200).default(60),
  buscar: z.string().trim().max(100).optional(),
  categoriaId: esquemaIdNumerico.optional(),
  /** Solo los productos que tienen esta etiqueta. */
  etiquetaId: esquemaIdNumerico.optional(),
  /** Solo los productos de una promoción vigente: «l:<lote>» (varios productos) o «p:<id>» (una oferta suelta). */
  campana: z.string().regex(/^(l:[0-9a-f-]{36}|p:\d{1,9})$/, 'La promoción no es válida').optional(),
  /** Solo los productos que hoy están en oferta. */
  ofertas: z.preprocess((v) => v === '1' || v === 'true' || v === true, z.boolean()).default(false),
});

export const esquemaSecciones = z.object({ limite: z.coerce.number().int().min(1).max(30).default(10) });

export type DatosCrearProducto = z.infer<typeof esquemaCrearProducto>;
export type DatosActualizarPrecios = z.infer<typeof esquemaActualizarPrecios>;
export type DatosEditarProducto = z.infer<typeof esquemaEditarProducto>;
export type FiltrosProductos = z.infer<typeof esquemaFiltrosProductos>;
export type FiltrosCatalogo = z.infer<typeof esquemaFiltrosCatalogo>;
