/** Carga de la API de Google Maps para el navegador (una sola vez) y los pocos tipos que usa la aplicación. */

export interface GPunto {
  lat: number;
  lng: number;
}

interface GEvento {
  latLng?: { lat(): number; lng(): number } | null;
}

export interface GMapa {
  fitBounds(limites: unknown, relleno?: number): void;
  setCenter(punto: GPunto): void;
  setZoom(zoom: number): void;
  panTo(punto: GPunto): void;
  getZoom(): number | undefined;
  setOptions(opciones: Record<string, unknown>): void;
  addListener(evento: string, manejador: (e: GEvento) => void): { remove(): void };
}

export interface GMarcador {
  setMap(mapa: GMapa | null): void;
  getPosition(): { lat(): number; lng(): number } | null | undefined;
  addListener(evento: string, manejador: (e: GEvento) => void): { remove(): void };
}

export interface GoogleMapsApi {
  maps: {
    Map: new (elemento: HTMLElement, opciones: Record<string, unknown>) => GMapa;
    LatLngBounds: new () => { extend(punto: GPunto): void };
    Marker: new (opciones: Record<string, unknown>) => GMarcador;
    Size: new (ancho: number, alto: number) => unknown;
    Point: new (x: number, y: number) => unknown;
  };
}

declare global {
  interface Window {
    google?: Partial<GoogleMapsApi>;
    __mapaGoogleListo?: () => void;
    gm_authFailure?: () => void;
  }
}

let promesa: Promise<GoogleMapsApi> | null = null;

/** Carga el script de Google Maps con la clave indicada. Falla con un mensaje claro si la clave no sirve. */
export function cargarGoogleMaps(clave: string): Promise<GoogleMapsApi> {
  if (promesa) return promesa;
  promesa = new Promise<GoogleMapsApi>((resolver, rechazar) => {
    if (window.google?.maps?.Marker) {
      resolver(window.google as GoogleMapsApi);
      return;
    }
    window.__mapaGoogleListo = () => resolver(window.google as GoogleMapsApi);
    // Google llama a esta función si rechaza la clave (restricciones, facturación, API sin habilitar).
    window.gm_authFailure = () => rechazar(new Error('Google rechazó la clave del mapa. Revisá que esté habilitada la API «Maps JavaScript» y que la clave permita esta dirección web.'));
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(clave)}&language=es&region=AR&v=weekly&callback=__mapaGoogleListo`;
    script.async = true;
    script.onerror = () => rechazar(new Error('No se pudo cargar Google Maps. Revisá tu conexión.'));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    promesa = null; // permite reintentar
    throw error;
  });
  return promesa;
}

/** Desde este nivel de zoom (se ven las manzanas y los edificios) se muestran los pines de los lugares de interés de Google. */
export const ZOOM_CON_LUGARES = 17;

/**
 * Mapa simple: se ven los colores de las plazas y parques, pero no sus pines ni nombres (ni los íconos de las estaciones),
 * para que resalten solo nuestros pines.
 */
export const ESTILO_SIMPLE: Record<string, unknown>[] = [
  { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
];

/** Estilo del mapa según el zoom: simple, salvo que se acerque muchísimo. */
export function estiloSegunZoom(zoom: number | undefined): Record<string, unknown>[] {
  return zoom !== undefined && zoom >= ZOOM_CON_LUGARES ? [] : ESTILO_SIMPLE;
}

const ANCHO_PIN = 34;
const ALTO_PIN = 44;

/** Pin del mapa como imagen SVG (gota de color con un texto corto adentro), para usar como ícono de un marcador. */
export type SimboloDePin = 'comercio' | 'deposito';

/** Dibujo (en blanco) que va dentro del pin: un negocio con su toldo, o un depósito con su portón. */
function dibujoDe(simbolo: SimboloDePin, color: string): string {
  if (simbolo === 'deposito') {
    return `<path d="M9 15.8 17 9.3l8 6.5V23H9z" fill="#ffffff"/><rect x="12.8" y="16.8" width="8.4" height="6.2" fill="${color}"/><path d="M12.8 19h8.4M12.8 21h8.4" stroke="#ffffff" stroke-width="0.9"/>`;
  }
  return `<path d="M10.2 14.6 11.7 9.6h10.6l1.5 5z" fill="#ffffff"/><path d="M11.3 15.6v6.9h11.4v-6.9" fill="none" stroke="#ffffff" stroke-width="1.8"/><rect x="15.3" y="17.6" width="3.4" height="4.9" fill="#ffffff"/>`;
}

export function iconoDePin(color: string, glifo: string | undefined, escala = 1, simbolo: SimboloDePin | undefined = undefined): { url: string; ancho: number; alto: number; anclaX: number; anclaY: number } {
  const seguro = (glifo ?? '').replace(/[<>&"']/g, '');
  const colorSeguro = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1f5bea';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO_PIN}" height="${ALTO_PIN}" viewBox="0 0 ${ANCHO_PIN} ${ALTO_PIN}"><path d="M17 1C8.7 1 2 7.5 2 15.6 2 26.5 17 43 17 43s15-16.5 15-27.4C32 7.5 25.3 1 17 1z" fill="${colorSeguro}" stroke="#ffffff" stroke-width="2"/>${seguro ? `<text x="17" y="20.5" font-family="Arial,sans-serif" font-size="13" font-weight="700" text-anchor="middle" fill="#ffffff">${seguro}</text>` : simbolo ? dibujoDe(simbolo, colorSeguro) : '<circle cx="17" cy="16" r="5" fill="#ffffff"/>'}</svg>`;
  return { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, ancho: ANCHO_PIN * escala, alto: ALTO_PIN * escala, anclaX: (ANCHO_PIN / 2) * escala, anclaY: (ALTO_PIN - 1) * escala };
}

/** Colores de los pines (uno por zona, en orden). */
/**
 * Ícono de un grupo de pines: una rueda dividida en los colores de lo que agrupa (según cuántos hay de cada color) con la
 * cantidad en el centro. Si todos son del mismo color (la misma zona), es una rueda de un solo color.
 */
export function iconoDeGrupo(porColor: [string, number][], total: number): { url: string; tamano: number } {
  const tamano = 54;
  const c = tamano / 2;
  const r = 18.5;
  const largoTotal = 2 * Math.PI * r;
  let acumulado = 0;
  const arcos = [...porColor]
    .sort((a, b) => b[1] - a[1])
    .map(([color, n]) => {
      const largo = (n / total) * largoTotal;
      const arco = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-dasharray="${largo.toFixed(2)} ${(largoTotal - largo).toFixed(2)}" stroke-dashoffset="${(-acumulado).toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>`;
      acumulado += largo;
      return arco;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tamano}" height="${tamano}" viewBox="0 0 ${tamano} ${tamano}"><circle cx="${c}" cy="${c}" r="25" fill="#ffffff" fill-opacity="0.95"/>${arcos}<circle cx="${c}" cy="${c}" r="14" fill="#ffffff"/><text x="${c}" y="${c + 5}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="#111318">${total}</text></svg>`;
  return { url: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg), tamano };
}

export const COLORES_DE_ZONA = ['#1f5bea', '#d97706', '#7c3aed', '#0d9488', '#db2777', '#4d7c0f', '#0891b2', '#b45309'];
export const COLOR_ENTREGADO = '#16a34a';
export const COLOR_PENDIENTE = '#1f5bea';
export const COLOR_DEUDA = '#dc2626';
export const COLOR_SALIDA = '#111827';
