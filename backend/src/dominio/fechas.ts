/**
 * Utilidades de fechas en hora de Argentina (UTC-3, sin horario de verano). Las fechas de calendario
 * se manejan como texto 'aaaa-mm-dd' para evitar corrimientos por zona horaria.
 */

const MS_HORA = 3_600_000;

/** Fecha de hoy en Argentina como 'aaaa-mm-dd'. */
export function hoyArgentina(ahora: Date): string {
  return new Date(ahora.getTime() - 3 * MS_HORA).toISOString().slice(0, 10);
}

/** Suma (o resta) días a una fecha 'aaaa-mm-dd'. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
export function diaIso(fecha: string): number {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay() || 7;
}

/** Diferencia en días (b − a) entre dos fechas 'aaaa-mm-dd'. */
export function diferenciaDias(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Momento exacto de una fecha 'aaaa-mm-dd' a una hora local de Argentina. */
export function momento(fecha: string, hora: number, minuto = 0): Date {
  const hh = String(hora).padStart(2, '0');
  const mm = String(minuto).padStart(2, '0');
  return new Date(`${fecha}T${hh}:${mm}:00-03:00`);
}

/** Primer día del mes de una fecha 'aaaa-mm-dd' (con un desplazamiento en meses) y el primer día del mes siguiente. */
export function limitesDelMes(fecha: string, desplazamiento = 0): { desde: string; hasta: string } {
  const [anio, mes] = fecha.split('-').map(Number) as [number, number];
  const armar = (m: number): string => {
    const total = anio * 12 + (m - 1);
    return `${Math.floor(total / 12)}-${String((((total % 12) + 12) % 12) + 1).padStart(2, '0')}-01`;
  };
  return { desde: armar(mes + desplazamiento), hasta: armar(mes + desplazamiento + 1) };
}
