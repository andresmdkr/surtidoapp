/** Validación y formato de CUIT/CUIL (la misma regla que aplica el servidor). */

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export function esCuitValido(texto: string): boolean {
  const d = texto.replace(/[-\s]/g, '');
  if (!/^\d{11}$/.test(d)) return false;
  if (!['20', '23', '24', '27', '30', '33', '34'].includes(d.slice(0, 2))) return false;
  const suma = [...d.slice(0, 10)].reduce((acc, n, i) => acc + Number(n) * PESOS[i]!, 0);
  const digito = 11 - (suma % 11);
  return (digito === 11 ? 0 : digito) === Number(d[10]);
}

/** "20123456786" → "20-12345678-6". Si no tiene 11 dígitos lo devuelve tal cual. */
export function formatearCuit(texto: string): string {
  const d = texto.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : texto;
}
