import { describe, expect, it } from 'vitest';
import { calcularReposicion, clasificarRotacion } from '../src/dominio/reposicion.js';

describe('reposición sugerida', () => {
  it('apunta a 14 días de venta y pide la diferencia contra lo disponible (stock menos reservado)', () => {
    expect(calcularReposicion({ stock: 6, reservado: 2, minimo: 5, vendidoEnElPeriodo: 60 })).toEqual({ ventaDiaria: 2, diasDeStock: 2, sugerido: 24 });
  });

  it('si se vende poco, repone hasta el mínimo', () => {
    expect(calcularReposicion({ stock: 1, reservado: 0, minimo: 5, vendidoEnElPeriodo: 3 })).toMatchObject({ ventaDiaria: 0.1, sugerido: 4 });
  });

  it('sin ventas no hay días de stock; con stock de sobra no se pide nada; lo reservado no cuenta como disponible', () => {
    expect(calcularReposicion({ stock: 0, reservado: 0, minimo: 3, vendidoEnElPeriodo: 0 })).toEqual({ ventaDiaria: 0, diasDeStock: null, sugerido: 3 });
    expect(calcularReposicion({ stock: 100, reservado: 0, minimo: 5, vendidoEnElPeriodo: 30 })).toMatchObject({ diasDeStock: 100, sugerido: 0 });
    expect(calcularReposicion({ stock: 10, reservado: 10, minimo: 0, vendidoEnElPeriodo: 30 })).toMatchObject({ diasDeStock: 0, sugerido: 14 });
  });
});

describe('rotación de un producto (para pedir menos de lo que se mueve poco)', () => {
  it('sin ventas en 90 días y con antigüedad suficiente: producto parado', () => {
    expect(clasificarRotacion({ disponible: 40, vendidoEnLaVentana: 0, diasDesdeElAlta: 200 })).toEqual({ rotacion: 'sin_ventas', diasDeCobertura: null });
  });

  it('si se dio de alta hace menos de 90 días, todavía no se puede juzgar', () => {
    expect(clasificarRotacion({ disponible: 40, vendidoEnLaVentana: 0, diasDesdeElAlta: 20 })).toEqual({ rotacion: 'nuevo', diasDeCobertura: null });
  });

  it('baja rotación: lo que hay alcanza para más de 60 días al ritmo de los últimos 90', () => {
    // 9 vendidas en 90 días = 0,1 por día; con 30 disponibles alcanzan 300 días.
    expect(clasificarRotacion({ disponible: 30, vendidoEnLaVentana: 9, diasDesdeElAlta: 300 })).toEqual({ rotacion: 'baja', diasDeCobertura: 300 });
  });

  it('rotación normal: alcanza 60 días o menos (el límite exacto no es baja)', () => {
    // 90 vendidas = 1 por día; 60 disponibles alcanzan justo 60 días.
    expect(clasificarRotacion({ disponible: 60, vendidoEnLaVentana: 90, diasDesdeElAlta: 300 })).toEqual({ rotacion: 'normal', diasDeCobertura: 60 });
    expect(clasificarRotacion({ disponible: 61, vendidoEnLaVentana: 90, diasDesdeElAlta: 300 }).rotacion).toBe('baja');
    // Sin nada disponible no hay exceso.
    expect(clasificarRotacion({ disponible: 0, vendidoEnLaVentana: 90, diasDesdeElAlta: 300 })).toEqual({ rotacion: 'normal', diasDeCobertura: 0 });
  });
});
