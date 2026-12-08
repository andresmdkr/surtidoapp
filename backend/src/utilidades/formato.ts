/** Formatos para los textos de los avisos: pesos argentinos `$1.234.567` y fechas `dd/mm/aaaa`. */

const entero = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const conCentavos = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Importe en pesos (string de la base o número): sin centavos si es redondo, con centavos si no. */
export function formatearImporte(monto: string | number): string {
  const numero = typeof monto === 'string' ? Number(monto) : monto;
  if (!Number.isFinite(numero)) return '$0';
  const redondo = Math.round(numero * 100) % 100 === 0;
  return `${numero < 0 ? '-' : ''}$${(redondo ? entero : conCentavos).format(Math.abs(numero))}`;
}

/** 'aaaa-mm-dd' → 'dd/mm/aaaa'. */
export function formatearFecha(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return `${dia}/${mes}/${anio}`;
}
