/**
 * Cálculo de importes del pedido en el navegador: el MISMO que hace el servidor (backend/src/dominio/iva.ts),
 * para que el total que se ve antes de enviar coincida con el que se guarda. Todo en centavos enteros.
 */

export function pesosACentavos(monto: string | number): number {
  return Math.round(Number(monto) * 100);
}

export interface LineaCalculada {
  subtotal: number;
  subtotalNeto: number;
  subtotalIva: number;
}

/** Subtotal con IVA, neto e IVA de una línea. El neto se redondea al centavo y el IVA es la diferencia. */
export function calcularLinea(precioConIvaCent: number, cantidad: number, alicuotaPorcentaje: number): LineaCalculada {
  const puntosBase = Math.round(alicuotaPorcentaje * 100);
  const subtotal = precioConIvaCent * cantidad;
  const subtotalNeto = Math.round((subtotal * 10000) / (10000 + puntosBase));
  return { subtotal, subtotalNeto, subtotalIva: subtotal - subtotalNeto };
}

export interface TotalesCarrito {
  neto: number;
  iva: number;
  total: number;
  unidades: number;
}

export function calcularTotales(lineas: readonly { precio: string; cantidad: number; alicuotaIva: number }[]): TotalesCarrito {
  let neto = 0;
  let iva = 0;
  let unidades = 0;
  for (const l of lineas) {
    const c = calcularLinea(pesosACentavos(l.precio), l.cantidad, l.alicuotaIva);
    neto += c.subtotalNeto;
    iva += c.subtotalIva;
    unidades += l.cantidad;
  }
  return { neto, iva, total: neto + iva, unidades };
}
