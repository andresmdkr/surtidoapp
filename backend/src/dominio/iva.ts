/**
 * Cálculo de IVA. Los precios del catálogo incluyen IVA; el neto y el IVA se derivan.
 * Todo se calcula en centavos enteros para no arrastrar errores de punto flotante.
 */

export type Centavos = number;

export interface LineaCalculada {
  /** Importe de la línea con IVA incluido. */
  subtotal: Centavos;
  subtotalNeto: Centavos;
  subtotalIva: Centavos;
  /** Precio unitario neto en pesos con 4 decimales (ej. "826.4463"). */
  precioUnitarioNeto: string;
}

/** Pasa un monto en pesos ("1234.5" o 1234.5) a centavos enteros. */
export function pesosACentavos(monto: string | number): Centavos {
  const numero = typeof monto === 'string' ? Number(monto) : monto;
  if (!Number.isFinite(numero)) throw new Error(`Monto inválido: ${monto}`);
  return Math.round(numero * 100);
}

/** Pasa centavos enteros a un monto en pesos con 2 decimales ("1234.50"). */
export function centavosAPesos(centavos: Centavos): string {
  return (centavos / 100).toFixed(2);
}

/**
 * Calcula una línea de pedido. El neto se redondea al centavo y el IVA es la diferencia,
 * de modo que neto + IVA siempre da exactamente el subtotal.
 */
export function calcularLinea(
  precioConIva: Centavos,
  cantidad: number,
  alicuotaPorcentaje: number,
): LineaCalculada {
  if (!Number.isInteger(cantidad) || cantidad <= 0) throw new Error('La cantidad debe ser un entero positivo');
  const puntosBase = Math.round(alicuotaPorcentaje * 100); // 21 % -> 2100
  const subtotal = precioConIva * cantidad;
  const subtotalNeto = Math.round((subtotal * 10000) / (10000 + puntosBase));
  const netoUnitarioDiezMilesimas = Math.round((precioConIva * 100 * 10000) / (10000 + puntosBase));
  return {
    subtotal,
    subtotalNeto,
    subtotalIva: subtotal - subtotalNeto,
    precioUnitarioNeto: (netoUnitarioDiezMilesimas / 10000).toFixed(4),
  };
}
