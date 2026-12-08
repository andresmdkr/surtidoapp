import { diaIso, sumarDias } from './fechas.js';

/** Días de la semana ISO: 1 = lunes … 7 = domingo. */
export const NOMBRES_DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

/**
 * Próxima fecha de entrega de una zona: el primer día de reparto POSTERIOR a `desde` (un pedido hecho
 * hoy no se entrega hoy, hay que prepararlo). Devuelve null si la zona no tiene días de entrega.
 */
export function proximaFechaDeEntrega(diasEntrega: readonly number[], desde: string): string | null {
  if (diasEntrega.length === 0) return null;
  for (let i = 1; i <= 7; i++) {
    const candidata = sumarDias(desde, i);
    if (diasEntrega.includes(diaIso(candidata))) return candidata;
  }
  return null;
}
