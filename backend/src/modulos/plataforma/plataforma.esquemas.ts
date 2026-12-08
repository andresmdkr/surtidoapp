import { z } from 'zod';
import { esquemaDinero, esquemaPaginacion } from '../../utilidades/esquemas.js';

const texto = (nombre: string, min: number, max: number) =>
  z.string({ required_error: `${nombre} es obligatorio` }).trim().min(min, `${nombre} es demasiado corto`).max(max, `${nombre} es demasiado largo`);

const opcional = <T extends z.ZodTypeAny>(esquema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), esquema.nullish());

export const esquemaPlan = z.object({
  nombre: texto('El nombre', 2, 60),
  descripcion: opcional(z.string().trim().max(300)),
  precioMensual: esquemaDinero,
  activo: z.boolean().default(true),
});
export type DatosPlan = z.infer<typeof esquemaPlan>;

export const esquemaPeriodo = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El período debe tener el formato aaaa-mm');

export const esquemaNuevaDistribuidora = z.object({
  nombre: texto('El nombre', 2, 100),
  razonSocial: opcional(z.string().trim().max(150)),
  cuit: opcional(z.string().trim().max(13)),
  condicionIva: opcional(z.enum(['responsable_inscripto', 'monotributo', 'exento'])),
  domicilio: opcional(z.string().trim().max(200)),
  puntoVenta: opcional(z.coerce.number().int().min(1).max(99999)),
  admin: z.object({ nombre: texto('El nombre del administrador', 2, 100), email: z.string().trim().email('El email no es válido').max(100) }),
  planId: z.coerce.number().int().positive().nullish(),
  /** Si no se indica, se usa el precio del plan. */
  precioMensual: esquemaDinero.nullish(),
  diaVencimiento: z.coerce.number().int().min(1).max(28).default(10),
});
export type DatosNuevaDistribuidora = z.infer<typeof esquemaNuevaDistribuidora>;

export const esquemaSuscripcion = z.object({
  planId: z.coerce.number().int().positive().nullable(),
  precioMensual: esquemaDinero.nullable(),
  diaVencimiento: z.coerce.number().int().min(1).max(28),
});
export type DatosSuscripcion = z.infer<typeof esquemaSuscripcion>;

export const esquemaCambioEstado = z.object({
  estado: z.enum(['activa', 'suspendida', 'baja']),
  /** Obligatorio al suspender o dar de baja (queda registrado y se le muestra a la distribuidora). */
  motivo: opcional(z.string().trim().max(300)),
});

export const esquemaFiltroDistribuidoras = z.object({
  estado: z.enum(['activa', 'suspendida', 'baja']).optional(),
  buscar: z.string().trim().max(100).optional(),
});

export const esquemaFiltroCobros = esquemaPaginacion.extend({
  estado: z.enum(['pendiente', 'pagado', 'anulado', 'vencido']).optional(),
  distribuidoraId: z.coerce.number().int().positive().optional(),
  periodo: esquemaPeriodo.optional(),
});

export const esquemaPagoCobro = z.object({
  medio: z.enum(['efectivo', 'transferencia', 'mercado_pago', 'otro']),
  referencia: opcional(z.string().trim().max(100)),
});

export const esquemaAnulacion = z.object({ motivo: texto('El motivo', 3, 300) });

export const esquemaGenerarCobro = z.object({ periodo: esquemaPeriodo });
