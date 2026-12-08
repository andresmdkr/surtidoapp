import { z } from 'zod';
import { esquemaPassword } from '../../seguridad/contrasenas.js';
import { ROLES_DE_DISTRIBUIDORA as ROLES } from '../../seguridad/permisos.js';

const nombre = z.string().trim().min(2, 'El nombre es muy corto').max(100, 'El nombre es muy largo');
const email = z.string().trim().toLowerCase().max(254).email('El email no es válido');
const id = z.coerce.number().int().positive();
/** Comisión del preventista, en porcentaje (null = sin comisión). Solo se guarda para ese rol. */
const comisionPorcentaje = z.coerce.number({ invalid_type_error: 'La comisión tiene que ser un número' }).min(0, 'La comisión no puede ser negativa').max(100, 'La comisión no puede superar el 100 %').multipleOf(0.01, 'Usá hasta dos decimales').nullable().optional();

export const esquemaId = z.object({ id });

export const esquemaListado = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
  buscar: z.string().trim().max(100).optional(),
  rol: z.enum(ROLES).optional(),
  activo: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  comercioId: id.optional(),
});

export const esquemaCrearUsuario = z.object({
  nombre,
  email,
  rol: z.enum(ROLES),
  comercioId: id.nullish(),
  comisionPorcentaje,
  /** Opcional: si se omite, el sistema genera una contraseña temporal y la devuelve una sola vez. */
  password: esquemaPassword.optional(),
});

export const esquemaEditarUsuario = z
  .object({
    nombre: nombre.optional(),
    rol: z.enum(ROLES).optional(),
    comercioId: id.nullable().optional(),
    comisionPorcentaje,
    activo: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para modificar');

export type DatosCrearUsuario = z.infer<typeof esquemaCrearUsuario>;
export type DatosEditarUsuario = z.infer<typeof esquemaEditarUsuario>;
export type FiltrosListado = z.infer<typeof esquemaListado>;
