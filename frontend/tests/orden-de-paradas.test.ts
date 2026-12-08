import { describe, expect, it } from 'vitest';
import type { ParadaDeReparto } from '../src/api/mapas';
import { aplicarOrdenManual, intercambiar, sugerir, tieneLugar } from '../src/paginas/pedidos/reparto/ordenDeParadas';

const parada = (pedidoId: number, ubicacion: { latitud: number; longitud: number } | null): ParadaDeReparto => ({
  pedidoId,
  numero: pedidoId,
  estado: 'preparado',
  total: '1000.00',
  fechaEntrega: null,
  orden: null,
  salioAReparto: false,
  pausada: false,
  comercio: { id: pedidoId, nombre: `Comercio ${pedidoId}`, direccion: null, telefono: null, zona: null, ubicacion },
});

describe('orden de las paradas del reparto', () => {
  it('«intercambiar» mueve una parada con su vecina y no se sale de los bordes', () => {
    expect(intercambiar([1, 2, 3], 2, -1)).toEqual([2, 1, 3]);
    expect(intercambiar([1, 2, 3], 2, 1)).toEqual([1, 3, 2]);
    expect(intercambiar([1, 2, 3], 1, -1)).toBeNull();
    expect(intercambiar([1, 2, 3], 3, 1)).toBeNull();
    expect(intercambiar([1, 2, 3], 9, 1)).toBeNull();
  });

  it('el orden armado a mano manda; lo nuevo va al final, en el orden sugerido', () => {
    const [a, b, c, d] = [parada(1, null), parada(2, null), parada(3, null), parada(4, null)] as const;
    expect(aplicarOrdenManual([a, b, c, d], null).map((p) => p.pedidoId)).toEqual([1, 2, 3, 4]);
    expect(aplicarOrdenManual([a, b, c, d], [3, 1]).map((p) => p.pedidoId)).toEqual([3, 1, 2, 4]);
    // un pedido que ya no está se ignora
    expect(aplicarOrdenManual([a, b], [9, 2, 1]).map((p) => p.pedidoId)).toEqual([2, 1]);
  });

  it('lo sugerido arma el camino más corto desde el depósito y deja al final lo que no tiene lugar en el mapa', () => {
    const cerca = parada(1, { latitud: -31.54, longitud: -68.52 });
    const lejos = parada(2, { latitud: -31.7, longitud: -68.3 });
    const sinLugar = parada(3, null);
    expect(tieneLugar(sinLugar)).toBe(false);
    const salida = { latitud: -31.53, longitud: -68.52 };
    expect(sugerir(salida, [lejos, sinLugar, cerca]).map((p) => p.pedidoId)).toEqual([1, 2, 3]);
  });
});
