import { formatearFecha } from './formato';

/** Días de la semana ISO: 1 = lunes … 7 = domingo. */
export const DIAS_SEMANA = [
  { numero: 1, corto: 'Lu', largo: 'lunes' },
  { numero: 2, corto: 'Ma', largo: 'martes' },
  { numero: 3, corto: 'Mi', largo: 'miércoles' },
  { numero: 4, corto: 'Ju', largo: 'jueves' },
  { numero: 5, corto: 'Vi', largo: 'viernes' },
  { numero: 6, corto: 'Sá', largo: 'sábado' },
  { numero: 7, corto: 'Do', largo: 'domingo' },
] as const;

/** [1, 3, 5] → "lunes, miércoles y viernes". */
export function describirDias(dias: readonly number[]): string {
  const nombres = [...dias].sort((a, b) => a - b).map((n) => DIAS_SEMANA[n - 1]?.largo ?? '');
  if (nombres.length === 0) return 'Sin días de entrega';
  if (nombres.length === 1) return nombres[0]!;
  return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
}

/** Hoy en Argentina, como «aaaa-mm-dd». */
export const hoyArgentina = (ahora = new Date()): string => ahora.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/** "2026-10-07" → "miércoles 07/10/2026". */
export function describirFechaDeEntrega(fecha: string | null): string {
  if (!fecha) return '—';
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay() || 7;
  return `${DIAS_SEMANA[dia - 1]!.largo} ${formatearFecha(fecha)}`;
}

/** Suma (o resta) días a una fecha «aaaa-mm-dd». */
export function sumarDiasAFecha(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
