import { describe, expect, it } from 'vitest';
import { armarCuit, esCuitValido } from '../src/dominio/cuit.js';
import { calcularLinea, centavosAPesos, pesosACentavos } from '../src/dominio/iva.js';

describe('calcularLinea (IVA incluido en el precio)', () => {
  it('separa neto e IVA al 21 %', () => {
    const l = calcularLinea(pesosACentavos(1210), 1, 21);
    expect(l.subtotalNeto).toBe(100000);
    expect(l.subtotalIva).toBe(21000);
    expect(l.subtotal).toBe(121000);
    expect(l.precioUnitarioNeto).toBe('1000.0000');
  });

  it('separa neto e IVA al 10,5 %', () => {
    const l = calcularLinea(pesosACentavos(1105), 2, 10.5);
    expect(l.subtotal).toBe(221000);
    expect(l.subtotalNeto).toBe(200000);
    expect(l.subtotalIva).toBe(21000);
  });

  it('neto + IVA siempre da exactamente el subtotal, aun con redondeos', () => {
    for (const precio of [1, 99, 12345, 6199999, 33333]) {
      for (const cantidad of [1, 3, 7, 24]) {
        for (const alicuota of [0, 10.5, 21, 27]) {
          const l = calcularLinea(precio, cantidad, alicuota);
          expect(l.subtotalNeto + l.subtotalIva).toBe(l.subtotal);
        }
      }
    }
  });

  it('con alícuota 0 el neto es igual al total', () => {
    const l = calcularLinea(5000, 2, 0);
    expect(l.subtotalNeto).toBe(10000);
    expect(l.subtotalIva).toBe(0);
  });

  it('rechaza cantidades inválidas', () => {
    expect(() => calcularLinea(1000, 0, 21)).toThrow();
    expect(() => calcularLinea(1000, 1.5, 21)).toThrow();
  });

  it('convierte pesos y centavos sin errores de punto flotante', () => {
    expect(pesosACentavos('19.99')).toBe(1999);
    expect(pesosACentavos(0.1 + 0.2)).toBe(30);
    expect(centavosAPesos(123456)).toBe('1234.56');
  });
});

describe('CUIT', () => {
  it('valida CUITs reales (con y sin guiones)', () => {
    expect(esCuitValido('30-50001091-2')).toBe(true); // ARCA (ex AFIP)
    expect(esCuitValido('30500010912')).toBe(true);
  });

  it('rechaza dígito verificador incorrecto, formato o prefijo inválido', () => {
    expect(esCuitValido('30-50001091-3')).toBe(false);
    expect(esCuitValido('30-5000109-2')).toBe(false);
    expect(esCuitValido('99-50001091-2')).toBe(false);
  });

  it('armarCuit genera CUITs que pasan la validación', () => {
    for (const doc of [20123456, 31999111, 44000001]) {
      const cuit = armarCuit('20', doc);
      if (cuit) expect(esCuitValido(cuit)).toBe(true);
    }
  });
});
