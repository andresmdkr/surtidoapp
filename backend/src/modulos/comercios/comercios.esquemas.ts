import { z } from 'zod';
import { esCuitValido } from '../../dominio/cuit.js';
import { esquemaDinero, esquemaIdNumerico, esquemaPaginacion, vacioANulo } from '../../utilidades/esquemas.js';

export const CONDICIONES_IVA = ['responsable_inscripto', 'monotributo', 'exento', 'consumidor_final'] as const;
export type CondicionIva = (typeof CONDICIONES_IVA)[number];

const nombre = z.string({ required_error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre es muy corto').max(100, 'El nombre es muy largo');
const textoOpcional = (max: number, mensaje: string) => z.preprocess(vacioANulo, z.string().trim().max(max, mensaje).nullable().optional());

/** CUIT con o sin guiones: se valida el dígito verificador y se guarda como `NN-NNNNNNNN-D`. */
const cuit = z.preprocess(
  vacioANulo,
  z
    .string()
    .trim()
    .refine((v) => esCuitValido(v), 'El CUIT no es válido (revisá los 11 dígitos)')
    .transform((v) => {
      const d = v.replace(/-/g, '');
      return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
    })
    .nullable()
    .optional(),
);

const telefono = z.preprocess(
  vacioANulo,
  z.string().trim().max(30, 'El teléfono es muy largo').regex(/^[0-9+()\-\s]+$/, 'El teléfono solo puede tener números, espacios, + y -').nullable().optional(),
);
const email = z.preprocess(vacioANulo, z.string().trim().toLowerCase().max(254).email('El email no es válido').nullable().optional());

/** null = sin tope; "0" = solo contado; mayor a cero = deuda máxima permitida. */
const limiteCredito = z.preprocess(vacioANulo, esquemaDinero.nullable().optional());

/** Latitud y longitud van juntas (o las dos o ninguna); null borra la ubicación. */
const latitud = z.preprocess(vacioANulo, z.coerce.number().min(-90, 'La latitud no es válida').max(90, 'La latitud no es válida').nullable().optional());
const longitud = z.preprocess(vacioANulo, z.coerce.number().min(-180, 'La longitud no es válida').max(180, 'La longitud no es válida').nullable().optional());

const campos = {
  nombre,
  razonSocial: textoOpcional(150, 'La razón social es muy larga'),
  cuit,
  condicionIva: z.enum(CONDICIONES_IVA),
  direccion: textoOpcional(200, 'La dirección es muy larga'),
  telefono,
  email,
  contacto: textoOpcional(100, 'El nombre de contacto es muy largo'),
  zonaId: z.preprocess(vacioANulo, esquemaIdNumerico.nullable().optional()),
  /** Preventista que atiende al comercio (null = sin asignar). */
  preventistaId: z.preprocess(vacioANulo, esquemaIdNumerico.nullable().optional()),
  limiteCredito,
};

export const esquemaCrearComercio = z.object({
  ...campos,
  condicionIva: campos.condicionIva.default('consumidor_final'),
  // Si no se indica, el comercio nuevo arranca sin crédito (solo contado): es lo más prudente.
  limiteCredito: z.preprocess(vacioANulo, esquemaDinero.nullable().optional()).default('0'),
});

export const esquemaEditarComercio = z
  .object({ ...campos, activo: z.boolean(), latitud, longitud })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para modificar')
  .refine((d) => (d.latitud === undefined) === (d.longitud === undefined) && (d.latitud === null) === (d.longitud === null), { message: 'La latitud y la longitud van juntas', path: ['latitud'] });

export const esquemaFiltrosComercios = esquemaPaginacion.extend({
  buscar: z.string().trim().max(100).optional(),
  zonaId: z.union([z.literal('sin'), esquemaIdNumerico]).optional(),
  preventistaId: z.union([z.literal('sin'), esquemaIdNumerico]).optional(),
  estado: z.enum(['activos', 'inactivos', 'todos']).default('activos'),
  condicionIva: z.enum(CONDICIONES_IVA).optional(),
  deuda: z.enum(['con_saldo', 'vencida']).optional(),
  orden: z.enum(['nombre', 'saldo', 'vencido', 'alta']).default('nombre'),
  direccion: z.enum(['asc', 'desc']).default('asc'),
});

/** Asignar (o quitar, con null) el preventista de los comercios de una zona. */
export const esquemaAsignarZona = z.object({
  zonaId: esquemaIdNumerico,
  preventistaId: esquemaIdNumerico.nullable(),
  /** true (lo más prudente): solo los comercios que todavía no tienen preventista; false: todos los de la zona. */
  soloSinPreventista: z.boolean().default(true),
});

export type DatosAsignarZona = z.infer<typeof esquemaAsignarZona>;
export type DatosCrearComercio = z.infer<typeof esquemaCrearComercio>;
export type DatosEditarComercio = z.infer<typeof esquemaEditarComercio>;
export type FiltrosComercios = z.infer<typeof esquemaFiltrosComercios>;
