import { z } from 'zod';

/** Identificador numérico que llega por URL o JSON. */
export const esquemaIdNumerico = z.coerce.number().int().positive();

export const esquemaParametroId = z.object({ id: esquemaIdNumerico });

/** Paginación estándar de los listados: `?pagina=1&limite=20`. */
export const esquemaPaginacion = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

/** Convierte "" en null (los campos opcionales de formularios llegan vacíos). */
export const vacioANulo = (valor: unknown): unknown => (typeof valor === 'string' && valor.trim() === '' ? null : valor);

/**
 * Importe en pesos como lo escribe una persona ("1234,5", "1234.50") o como número. Se normaliza a un
 * string con punto decimal y como máximo 2 decimales; nunca se usan floats para plata.
 */
export const esquemaDinero = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim().replace(',', '.'))
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'El importe no es válido (hasta 2 decimales)'));

/** Fecha 'aaaa-mm-dd' que existe en el calendario. */
export const esquemaFecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato aaaa-mm-dd')
  .refine((f) => !Number.isNaN(Date.parse(`${f}T12:00:00Z`)) && new Date(`${f}T12:00:00Z`).toISOString().startsWith(f), 'La fecha no existe');

export interface Pagina<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}

export function armarPagina<T>(datos: T[], total: number, pagina: number, limite: number): Pagina<T> {
  return { datos, total, pagina, limite };
}

/** Escapa los comodines de LIKE para que el texto buscado se tome literal. */
export const escaparLike = (texto: string): string => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Inicio y fin (hora argentina) de un rango de fechas 'aaaa-mm-dd', como instantes para PostgreSQL. */
export const inicioDelDia = (fecha: string): string => `${fecha}T00:00:00-03:00`;
export const inicioDelDiaSiguiente = (fecha: string): string => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T00:00:00-03:00`;
};
