import { describe, expect, it } from 'vitest';
import { ESTILO_SIMPLE, estiloSegunZoom, iconoDeGrupo, iconoDePin, ZOOM_CON_LUGARES } from '../src/utilidades/googleMaps';

describe('estilo del mapa', () => {
  it('es simple (sin lugares de interés ni estaciones) salvo que se acerque muchísimo', () => {
    expect(estiloSegunZoom(10)).toBe(ESTILO_SIMPLE);
    expect(estiloSegunZoom(ZOOM_CON_LUGARES - 1)).toBe(ESTILO_SIMPLE);
    expect(estiloSegunZoom(undefined)).toBe(ESTILO_SIMPLE);
    expect(estiloSegunZoom(ZOOM_CON_LUGARES)).toEqual([]);
    expect(estiloSegunZoom(21)).toEqual([]);
    // Se ocultan los pines y nombres de los lugares, no sus colores (plazas, parques).
    expect(ESTILO_SIMPLE).toEqual(expect.arrayContaining([{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }]));
    expect(JSON.stringify(ESTILO_SIMPLE)).not.toContain('geometry');
    expect(ZOOM_CON_LUGARES).toBe(17);
  });

  it('arma el pin como imagen con su color y su texto, sin dejar pasar código', () => {
    const pin = iconoDePin('#16a34a', '3', 1.3);
    const svg = decodeURIComponent(pin.url.split(',')[1]!);
    expect(svg).toContain('fill="#16a34a"');
    expect(svg).toContain('>3</text>');
    expect(pin.ancho).toBeCloseTo(44.2);
    expect(decodeURIComponent(iconoDePin('#1f5bea', '<script>x</script>').url.split(',')[1]!)).not.toContain('<script>');
    // Los pines sin texto llevan un dibujo: un negocio o un depósito.
    const negocio = decodeURIComponent(iconoDePin('#1f5bea', undefined, 1, 'comercio').url.split(',')[1]!);
    const deposito = decodeURIComponent(iconoDePin('#111827', undefined, 1, 'deposito').url.split(',')[1]!);
    expect(negocio).toContain('M10.2 14.6');
    expect(deposito).toContain('M9 15.8');
    expect(negocio).not.toEqual(deposito);
    expect(decodeURIComponent(iconoDePin('rojo', undefined).url.split(',')[1]!)).toContain('fill="#1f5bea"'); // color inválido: el de siempre
  });
});

describe('ícono de un grupo de pines', () => {
  const svg = (u: { url: string }): string => decodeURIComponent(u.url.replace('data:image/svg+xml;utf8,', ''));

  it('si todos son de la misma zona, es una rueda de un solo color con la cantidad', () => {
    const s = svg(iconoDeGrupo([['#1f5bea', 4]], 4));
    expect(s.match(/stroke="#1f5bea"/g)).toHaveLength(1);
    expect(s).toContain('>4</text>');
  });

  it('si hay varias zonas, cada una tiene su tramo, en proporción a cuántos pines aporta', () => {
    const s = svg(iconoDeGrupo([['#d97706', 1], ['#1f5bea', 3]], 4));
    expect(s.indexOf('#1f5bea')).toBeLessThan(s.indexOf('#d97706')); // primero la zona que más aporta
    const largos = [...s.matchAll(/stroke-dasharray="([\d.]+) /g)].map((m) => Number(m[1]));
    expect(largos).toHaveLength(2);
    expect(largos[0]! / largos[1]!).toBeCloseTo(3, 1);
  });
});
