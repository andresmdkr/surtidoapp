import { describe, expect, it } from 'vitest';
import { esCuitValido, formatearCuit } from '../src/utilidades/cuit';
import { describirDias, describirFechaDeEntrega } from '../src/utilidades/dias';
import { describirPresentacion, formatearAlicuota, parsearImporte } from '../src/utilidades/formato';

describe('CUIT', () => {
  it('valida el dígito verificador, con o sin guiones y espacios', () => {
    expect(esCuitValido('30-50001091-2')).toBe(true);
    expect(esCuitValido('30500010912')).toBe(true);
    expect(esCuitValido(' 30 50001091 2 ')).toBe(true);
  });
  it('rechaza dígito verificador incorrecto, largo o prefijo inválido y texto', () => {
    expect(esCuitValido('30-50001091-3')).toBe(false);
    expect(esCuitValido('30-5000109-2')).toBe(false);
    expect(esCuitValido('99-50001091-2')).toBe(false);
    expect(esCuitValido('abcdefghijk')).toBe(false);
    expect(esCuitValido('')).toBe(false);
  });
  it('lo formatea como NN-NNNNNNNN-D', () => {
    expect(formatearCuit('30500010912')).toBe('30-50001091-2');
    expect(formatearCuit('30-50001091-2')).toBe('30-50001091-2');
    expect(formatearCuit('1234')).toBe('1234');
  });
});

describe('días de reparto', () => {
  it('describe los días en lenguaje natural y en orden', () => {
    expect(describirDias([5, 1, 3])).toBe('lunes, miércoles y viernes');
    expect(describirDias([2, 4])).toBe('martes y jueves');
    expect(describirDias([6])).toBe('sábado');
    expect(describirDias([])).toBe('Sin días de entrega');
  });
  it('describe una fecha de entrega con su día de la semana', () => {
    expect(describirFechaDeEntrega('2026-10-07')).toBe('miércoles 07/10/2026');
    expect(describirFechaDeEntrega('2026-10-11')).toBe('domingo 11/10/2026');
    expect(describirFechaDeEntrega(null)).toBe('—');
  });
});

describe('parsearImporte (lo que escribe una persona)', () => {
  it('entiende el formato argentino con coma decimal y punto de miles', () => {
    expect(parsearImporte('1.234,50')).toBe('1234.50');
    expect(parsearImporte('1234,5')).toBe('1234.50');
    expect(parsearImporte('1.234.567')).toBe('1234567.00');
    expect(parsearImporte('$ 62.000')).toBe('62000.00');
  });
  it('acepta punto decimal y enteros', () => {
    expect(parsearImporte('12.5')).toBe('12.50');
    expect(parsearImporte('1500000')).toBe('1500000.00');
    expect(parsearImporte('0')).toBe('0.00');
  });
  it('rechaza lo que no es un importe', () => {
    for (const malo of ['', '   ', 'abc', '-5', '10,999', '1,2,3', '12a', '99999999999']) expect(parsearImporte(malo), malo).toBeNull();
  });
});

describe('presentación y alícuota', () => {
  it('describe la presentación de venta', () => {
    expect(describirPresentacion('caja', 12)).toBe('Caja x 12');
    expect(describirPresentacion('unidad', 1)).toBe('Unidad');
  });
  it('muestra la alícuota con coma decimal', () => {
    expect(formatearAlicuota(21)).toBe('21 %');
    expect(formatearAlicuota(10.5)).toBe('10,5 %');
  });
});
