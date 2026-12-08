import { z } from 'zod';
import { esCuitValido } from '../../dominio/cuit.js';
import { esquemaFecha, esquemaIdNumerico, esquemaPaginacion, vacioANulo } from '../../utilidades/esquemas.js';

const texto = (max: number, mensaje: string) => z.preprocess(vacioANulo, z.string().trim().min(2, mensaje).max(max, mensaje).nullable());

/** Datos del emisor (la distribuidora) que ARCA exige para facturar. */
export const esquemaConfiguracionFacturacion = z
  .object({
    razonSocial: texto(150, 'La razón social es obligatoria (hasta 150 caracteres)'),
    cuit: z.preprocess(
      vacioANulo,
      z
        .string()
        .trim()
        .refine((v) => esCuitValido(v), 'El CUIT no es válido (revisá los 11 dígitos)')
        .transform((v) => {
          const d = v.replace(/-/g, '');
          return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
        })
        .nullable(),
    ),
    condicionIva: z.enum(['responsable_inscripto', 'monotributo', 'exento'], { errorMap: () => ({ message: 'Elegí la condición frente al IVA' }) }),
    domicilio: texto(200, 'El domicilio es obligatorio (hasta 200 caracteres)'),
    inicioActividades: z.preprocess(vacioANulo, esquemaFecha.nullable()),
    puntoVenta: z.preprocess(vacioANulo, z.coerce.number().int('El punto de venta tiene que ser un número entero').min(1, 'El punto de venta va de 1 a 99999').max(99999, 'El punto de venta va de 1 a 99999').nullable()),
    ambienteArca: z.enum(['homologacion', 'produccion']),
  })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'No hay nada para modificar');

export const esquemaFiltrosFacturas = esquemaPaginacion.extend({
  estado: z.enum(['emitida', 'error', 'pendiente', 'anulada']).optional(),
  comercioId: esquemaIdNumerico.optional(),
  desde: esquemaFecha.optional(),
  hasta: esquemaFecha.optional(),
  buscar: z.string().trim().max(100).optional(),
});

export const esquemaAnularFactura = z.object({
  motivo: z.string({ required_error: 'Escribí el motivo de la anulación' }).trim().min(3, 'Escribí el motivo de la anulación (al menos 3 letras)').max(200, 'El motivo puede tener hasta 200 caracteres'),
});

export const esquemaFiltrosPendientes = esquemaPaginacion.extend({
  buscar: z.string().trim().max(100).optional(),
});

export type DatosConfiguracionFacturacion = z.infer<typeof esquemaConfiguracionFacturacion>;
export type FiltrosFacturas = z.infer<typeof esquemaFiltrosFacturas>;
export type DatosAnularFactura = z.infer<typeof esquemaAnularFactura>;
export type FiltrosPendientes = z.infer<typeof esquemaFiltrosPendientes>;
