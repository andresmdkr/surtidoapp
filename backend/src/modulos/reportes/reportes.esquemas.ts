import { z } from 'zod';
import { diferenciaDias } from '../../dominio/fechas.js';
import { esquemaFecha } from '../../utilidades/esquemas.js';

/** Un período como máximo de 3 años: evita consultas enormes por error. */
const MAX_DIAS = 366 * 3;

export const esquemaFiltrosReporte = z
  .object({
    desde: esquemaFecha.optional(),
    hasta: esquemaFecha.optional(),
    agrupar: z.enum(['dia', 'semana', 'mes']).default('dia'),
    limite: z.coerce.number().int().min(1).max(500).default(100),
    formato: z.enum(['json', 'csv']).default('json'),
  })
  .refine((f) => !f.desde || !f.hasta || f.desde <= f.hasta, { message: 'La fecha "desde" no puede ser posterior a "hasta"', path: ['desde'] })
  .refine((f) => !f.desde || !f.hasta || diferenciaDias(f.desde, f.hasta) <= MAX_DIAS, { message: 'El período no puede superar los 3 años', path: ['hasta'] });

export type FiltrosReporte = z.infer<typeof esquemaFiltrosReporte>;

export const REPORTES = ['ventas', 'productos', 'comercios', 'zonas', 'preventistas', 'perdidas', 'faltantes'] as const;
export type NombreReporte = (typeof REPORTES)[number];
export const esquemaNombreReporte = z.object({ nombre: z.enum(REPORTES) });
