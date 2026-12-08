import type { Punto } from '../api/mapas';

/**
 * Dónde está la persona ahora (una sola lectura del GPS del celular, cuando ella lo pide: no se sigue su ubicación).
 * Pide permiso al navegador; si no se puede, falla con un mensaje claro en español.
 */
export function obtenerUbicacionActual(): Promise<Punto> {
  return new Promise((resolver, rechazar) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      rechazar(new Error('Este dispositivo no permite saber dónde estás.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (posicion) => resolver({ latitud: posicion.coords.latitude, longitud: posicion.coords.longitude }),
      (error) =>
        rechazar(
          new Error(
            error.code === 1
              ? 'No diste permiso para usar tu ubicación. Podés activarlo en los ajustes del navegador.'
              : error.code === 3
                ? 'Tardó demasiado en encontrar tu ubicación.'
                : 'No se pudo saber dónde estás.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  });
}
