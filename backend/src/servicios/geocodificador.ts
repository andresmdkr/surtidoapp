import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface Coordenadas {
  latitud: number;
  longitud: number;
}

/** Convierte una dirección escrita en un punto del mapa. */
export interface Geocodificador {
  /** ¿Hay una clave configurada? Sin ella no se puede buscar. */
  readonly disponible: boolean;
  /** null = la dirección no se encontró. Si el servicio falla, lanza el error. */
  buscar(direccion: string): Promise<Coordenadas | null>;
}

export const geocodificadorNulo: Geocodificador = {
  disponible: false,
  async buscar() {
    return null;
  },
};

interface RespuestaGoogle {
  status: string;
  error_message?: string;
  results?: { geometry?: { location?: { lat: number; lng: number } } }[];
}

/** Geocodificación con la API de Google Maps (restringida a Argentina). */
export function crearGeocodificadorGoogle(clave: string, llamar: typeof fetch = fetch): Geocodificador {
  return {
    disponible: true,
    async buscar(direccion) {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', direccion);
      url.searchParams.set('components', 'country:AR');
      url.searchParams.set('region', 'ar');
      url.searchParams.set('language', 'es');
      url.searchParams.set('key', clave);
      const respuesta = await llamar(url, { signal: AbortSignal.timeout(10_000) });
      if (!respuesta.ok) throw new Error(`Google Maps respondió ${respuesta.status}`);
      const datos = (await respuesta.json()) as RespuestaGoogle;
      if (datos.status === 'ZERO_RESULTS') return null;
      if (datos.status !== 'OK') {
        // No se registra la clave: solo el motivo que informa Google.
        logger.warn({ estado: datos.status, mensaje: datos.error_message }, 'Google Maps no pudo ubicar la dirección');
        throw new Error(`Google Maps respondió ${datos.status}${datos.error_message ? `: ${datos.error_message}` : ''}`);
      }
      const punto = datos.results?.[0]?.geometry?.location;
      return punto ? { latitud: Number(punto.lat.toFixed(6)), longitud: Number(punto.lng.toFixed(6)) } : null;
    },
  };
}

/** Google si hay clave de servidor (o la general); si no, un reemplazo que avisa que falta configurarlo. */
export function crearGeocodificador(): Geocodificador {
  const clave = env.GOOGLE_MAPS_SERVER_KEY ?? env.GOOGLE_MAPS_API_KEY;
  return clave ? crearGeocodificadorGoogle(clave) : geocodificadorNulo;
}
