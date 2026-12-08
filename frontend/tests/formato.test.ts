import { describe, expect, it } from 'vitest';
import {
  formatearFecha,
  formatearFechaHora,
  formatearImporte,
  formatearMillones,
  formatearMoneda,
  iniciales,
  primerNombre,
  saludoSegunHora,
} from '../src/utilidades/formato';

describe('formatearMoneda', () => {
  it('usa punto de miles y el signo $ pegado, sin decimales por defecto', () => {
    expect(formatearMoneda(1234567)).toBe('$1.234.567');
    expect(formatearMoneda(0)).toBe('$0');
    expect(formatearMoneda(999)).toBe('$999');
    expect(formatearMoneda(38426900)).toBe('$38.426.900');
  });

  it('acepta los strings numéricos que devuelve la API', () => {
    expect(formatearMoneda('262108.50')).toBe('$262.109');
    expect(formatearMoneda('1210.00', { centavos: true })).toBe('$1.210,00');
  });

  it('muestra coma decimal cuando se piden centavos', () => {
    expect(formatearMoneda(1234.5, { centavos: true })).toBe('$1.234,50');
  });

  it('maneja negativos y no muestra "-$0"', () => {
    expect(formatearMoneda(-4500)).toBe('-$4.500');
    expect(formatearMoneda(-0.2)).toBe('$0');
  });

  it('devuelve una raya para valores no numéricos', () => {
    expect(formatearMoneda('abc')).toBe('—');
    expect(formatearMoneda(Number.NaN)).toBe('—');
  });
});

describe('formatearImporte', () => {
  it('muestra los centavos solo cuando los hay', () => {
    expect(formatearImporte('54420.00')).toBe('$54.420');
    expect(formatearImporte(16115.7)).toBe('$16.115,70');
    expect(formatearImporte('-2000.00')).toBe('-$2.000');
    expect(formatearImporte(0)).toBe('$0');
  });
});

describe('formatearMillones', () => {
  it('abrevia desde un millón con una coma decimal', () => {
    expect(formatearMillones(29_100_000)).toBe('$29,1 M');
    expect(formatearMillones(8_050_000)).toBe('$8,1 M');
    expect(formatearMillones(1_200_000)).toBe('$1,2 M');
  });

  it('debajo del millón usa el formato normal', () => {
    expect(formatearMillones(950_000)).toBe('$950.000');
  });
});

describe('formatearFecha', () => {
  it('pasa aaaa-mm-dd a dd/mm/aaaa sin corrimientos de zona horaria', () => {
    expect(formatearFecha('2026-10-05')).toBe('05/10/2026');
    expect(formatearFecha('2026-01-01')).toBe('01/01/2026');
    expect(formatearFecha('2026-12-31')).toBe('31/12/2026');
  });

  it('convierte un instante a hora argentina (UTC-3)', () => {
    // 01:30 UTC del 1/1 es todavía el 31/12 a las 22:30 en Argentina.
    expect(formatearFecha('2026-01-01T01:30:00Z')).toBe('31/12/2025');
    expect(formatearFechaHora('2026-01-01T01:30:00Z')).toBe('31/12/2025 22:30');
    expect(formatearFechaHora(new Date('2026-10-05T15:05:00Z'))).toBe('05/10/2026 12:05');
  });

  it('devuelve una raya si la fecha es inválida', () => {
    expect(formatearFecha('no es fecha')).toBe('—');
  });
});

describe('saludoSegunHora', () => {
  it('cambia según la hora de Argentina', () => {
    expect(saludoSegunHora(new Date('2026-10-05T11:00:00Z'))).toBe('Buenos días'); // 08:00
    expect(saludoSegunHora(new Date('2026-10-05T16:00:00Z'))).toBe('Buenas tardes'); // 13:00
    expect(saludoSegunHora(new Date('2026-10-05T23:30:00Z'))).toBe('Buenas noches'); // 20:30
    expect(saludoSegunHora(new Date('2026-10-05T04:00:00Z'))).toBe('Buenas noches'); // 01:00
  });
});

describe('nombres', () => {
  it('toma el primer nombre y las iniciales', () => {
    expect(primerNombre('Martín Rojas')).toBe('Martín');
    expect(primerNombre('  Ana  ')).toBe('Ana');
    expect(iniciales('Martín Rojas')).toBe('MR');
    expect(iniciales('Ana María Gómez López')).toBe('AL');
    expect(iniciales('Kiosco')).toBe('K');
  });
});
