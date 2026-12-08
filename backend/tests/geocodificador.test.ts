import { describe, expect, it, vi } from 'vitest';
import { crearGeocodificadorGoogle } from '../src/servicios/geocodificador.js';

const respuesta = (cuerpo: object, estado = 200): Response => new Response(JSON.stringify(cuerpo), { status: estado });

describe('geocodificador de Google', () => {
  it('pide la dirección restringida a Argentina y devuelve el punto con 6 decimales', async () => {
    const llamar = vi.fn().mockResolvedValue(respuesta({ status: 'OK', results: [{ geometry: { location: { lat: -31.5352123456, lng: -68.5321987654 } } }] }));
    const punto = await crearGeocodificadorGoogle('clave-secreta', llamar as unknown as typeof fetch).buscar('Mitre 450, San Juan');
    expect(punto).toEqual({ latitud: -31.535212, longitud: -68.532199 });
    const url = new URL(llamar.mock.calls[0]![0] as URL);
    expect(url.origin + url.pathname).toBe('https://maps.googleapis.com/maps/api/geocode/json');
    expect(url.searchParams.get('address')).toBe('Mitre 450, San Juan');
    expect(url.searchParams.get('components')).toBe('country:AR');
    expect(url.searchParams.get('key')).toBe('clave-secreta');
  });

  it('devuelve null si no hay resultados y falla (sin mostrar la clave) si Google rechaza el pedido', async () => {
    const sin = vi.fn().mockResolvedValue(respuesta({ status: 'ZERO_RESULTS', results: [] }));
    expect(await crearGeocodificadorGoogle('k', sin as unknown as typeof fetch).buscar('Nada')).toBeNull();

    const rechazo = vi.fn().mockResolvedValue(respuesta({ status: 'REQUEST_DENIED', error_message: 'API key invalid' }));
    const error = await crearGeocodificadorGoogle('clave-secreta', rechazo as unknown as typeof fetch).buscar('X').catch((e: Error) => e);
    expect((error as Error).message).toContain('REQUEST_DENIED');
    expect((error as Error).message).not.toContain('clave-secreta');

    const caida = vi.fn().mockResolvedValue(respuesta({}, 500));
    await expect(crearGeocodificadorGoogle('k', caida as unknown as typeof fetch).buscar('X')).rejects.toThrow('500');
  });
});
