import { describe, expect, it } from 'vitest';
import { calcularLinea, calcularTotales, pesosACentavos } from '../src/utilidades/iva';

describe('cálculo de importes en el navegador (igual al del servidor)', () => {
  it('separa neto e IVA de una línea', () => {
    expect(calcularLinea(121000, 3, 21)).toEqual({ subtotal: 363000, subtotalNeto: 300000, subtotalIva: 63000 });
    expect(calcularLinea(110500, 2, 10.5)).toEqual({ subtotal: 221000, subtotalNeto: 200000, subtotalIva: 21000 });
    expect(calcularLinea(5000, 2, 0)).toEqual({ subtotal: 10000, subtotalNeto: 10000, subtotalIva: 0 });
  });

  it('neto + IVA da exactamente el subtotal, aun con redondeos', () => {
    for (const precio of [1, 99, 12345, 6199999, 33333]) {
      for (const cantidad of [1, 3, 7, 24]) {
        for (const alicuota of [0, 10.5, 21, 27]) {
          const l = calcularLinea(precio, cantidad, alicuota);
          expect(l.subtotalNeto + l.subtotalIva).toBe(l.subtotal);
        }
      }
    }
  });

  it('calcula los totales del carrito con los mismos valores que el servidor', () => {
    const t = calcularTotales([
      { precio: '1210.00', cantidad: 3, alicuotaIva: 21 },
      { precio: '1105.00', cantidad: 2, alicuotaIva: 10.5 },
    ]);
    expect(t).toEqual({ neto: 500000, iva: 84000, total: 584000, unidades: 5 });
    expect(calcularTotales([])).toEqual({ neto: 0, iva: 0, total: 0, unidades: 0 });
  });

  it('convierte pesos a centavos sin errores de punto flotante', () => {
    expect(pesosACentavos('19.99')).toBe(1999);
    expect(pesosACentavos('62000.00')).toBe(6200000);
    expect(pesosACentavos(0.1 + 0.2)).toBe(30);
  });
});
