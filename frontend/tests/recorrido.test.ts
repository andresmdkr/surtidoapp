import { describe, expect, it } from 'vitest';
import { distanciaKm, enlacesDeNavegacion, largoDelRecorrido, ordenarRecorrido } from '../src/utilidades/recorrido';

const p = (latitud: number, longitud: number) => ({ latitud, longitud });

describe('recorrido', () => {
  it('calcula la distancia entre dos puntos (San Juan centro a Rawson, unos 5 km)', () => {
    expect(distanciaKm(p(-31.5375, -68.5364), p(-31.5375, -68.5364))).toBe(0);
    expect(distanciaKm(p(-31.5375, -68.5364), p(-31.5865, -68.5335))).toBeCloseTo(5.4, 0);
  });

  it('ordena las paradas para recorrer menos camino, partiendo del depósito', () => {
    // Paradas en línea hacia el este: 1 km, 2 km, 3 km del depósito; llegan desordenadas.
    const salida = p(0, 0);
    const paradas = [
      { id: 1, punto: p(0, 0.027) }, // ~3 km
      { id: 2, punto: p(0, 0.009) }, // ~1 km
      { id: 3, punto: p(0, 0.018) }, // ~2 km
    ];
    expect(ordenarRecorrido(salida, paradas).map((x) => x.id)).toEqual([2, 3, 1]);
  });

  it('mejora un recorrido que el vecino más cercano deja con un cruce (2-opt)', () => {
    const salida = p(0, 0);
    const paradas = [
      { id: 1, punto: p(0, 0.01) },
      { id: 2, punto: p(0.01, 0.02) },
      { id: 3, punto: p(0, 0.02) },
      { id: 4, punto: p(0.01, 0.01) },
    ];
    const orden = ordenarRecorrido(salida, paradas);
    const mejor = largoDelRecorrido(salida, orden);
    for (const candidato of [[1, 2, 3, 4], [1, 3, 2, 4], [4, 1, 3, 2], [1, 4, 2, 3], [4, 2, 3, 1]]) {
      expect(mejor).toBeLessThanOrEqual(largoDelRecorrido(salida, candidato.map((id) => paradas.find((x) => x.id === id)!)) + 1e-9);
    }
    expect(orden).toHaveLength(4);
  });

  it('es siempre el mismo para los mismos datos, funciona sin depósito y con pocas paradas', () => {
    const paradas = [{ id: 5, punto: p(0, 0.02) }, { id: 6, punto: p(0, 0.01) }, { id: 7, punto: p(0, 0.03) }];
    expect(ordenarRecorrido(null, paradas)).toEqual(ordenarRecorrido(null, [...paradas].reverse()));
    expect(ordenarRecorrido(null, [])).toEqual([]);
    expect(ordenarRecorrido(p(0, 0), [paradas[0]!])).toEqual([paradas[0]]);
    // Sin depósito, el largo no crece si se parte de la primera: queda en línea recta.
    expect(largoDelRecorrido(null, ordenarRecorrido(null, paradas))).toBeCloseTo(distanciaKm(p(0, 0.01), p(0, 0.03)), 3);
  });

  it('arma enlaces de Google Maps y los reparte en tramos de 10 paradas', () => {
    const una = enlacesDeNavegacion([{ punto: p(-31.5, -68.5) }]);
    expect(una).toHaveLength(1);
    expect(una[0]!.url).toBe('https://www.google.com/maps/dir/?api=1&destination=-31.5,-68.5&travelmode=driving');

    const tres = enlacesDeNavegacion([{ punto: p(-31.1, -68.1) }, { punto: p(-31.2, -68.2) }, { punto: p(-31.3, -68.3) }]);
    expect(tres[0]!.url).toContain('destination=-31.3,-68.3');
    expect(tres[0]!.url).toContain('waypoints=-31.1,-68.1%7C-31.2,-68.2');

    const muchas = enlacesDeNavegacion(Array.from({ length: 23 }, (_, i) => ({ punto: p(-31 - i / 100, -68) })));
    expect(muchas.map((t) => [t.desde, t.hasta])).toEqual([[1, 10], [11, 20], [21, 23]]);
    expect(muchas[1]!.url).toContain('origin=-31.09,-68'); // el tramo 2 sigue donde terminó el 1 (parada 10)
    expect(enlacesDeNavegacion([])).toEqual([]);
  });
});
