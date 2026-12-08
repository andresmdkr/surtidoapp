/** Un importe para el campo de texto: sin ceros de más y con coma decimal («55800» o «55800,5»). */
export const comoTexto = (valor: number): string => String(Number(valor.toFixed(2))).replace('.', ',');

/** Precio de oferta con un descuento, redondeado al peso (igual que lo calcula el servidor). */
export function precioConDescuento(precioNormal: string, descuento: number): number {
  return Math.round((Math.round(Number(precioNormal) * 100) * (100 - descuento)) / 100 / 100);
}
