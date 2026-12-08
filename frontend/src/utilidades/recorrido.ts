import type { Punto } from '../api/mapas';

/** Distancia en línea recta entre dos puntos, en kilómetros (fórmula de haversine). */
export function distanciaKm(a: Punto, b: Punto): number {
  const rad = (g: number): number => (g * Math.PI) / 180;
  const dLat = rad(b.latitud - a.latitud);
  const dLon = rad(b.longitud - a.longitud);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface ParadaConPunto {
  id: number;
  punto: Punto;
}

/** Largo total del recorrido: desde la salida (si hay) pasando por cada parada, sin volver. */
export function largoDelRecorrido(salida: Punto | null, paradas: ParadaConPunto[]): number {
  let total = 0;
  let anterior = salida;
  for (const p of paradas) {
    if (anterior) total += distanciaKm(anterior, p.punto);
    anterior = p.punto;
  }
  return total;
}

/**
 * Orden sugerido de las paradas para recorrer menos camino: se arma con el vecino más cercano (siempre ir a la parada
 * más próxima) y se mejora con 2-opt (se invierten tramos mientras eso acorte el recorrido). Parte de la salida y no
 * vuelve. Usa distancias en línea recta: es una guía, no reemplaza al GPS, pero con las decenas de paradas de un día
 * da un orden muy razonable. El resultado es siempre el mismo para los mismos datos.
 */
export function ordenarRecorrido(salida: Punto | null, paradas: ParadaConPunto[]): ParadaConPunto[] {
  if (paradas.length <= 1) return [...paradas];
  const pendientes = [...paradas].sort((x, y) => x.id - y.id);
  const orden: ParadaConPunto[] = [];
  // Sin punto de salida, se empieza por la primera parada de la lista.
  let actual: Punto | null = salida;
  if (!actual) {
    const primera = pendientes.shift()!;
    orden.push(primera);
    actual = primera.punto;
  }
  while (pendientes.length > 0) {
    let mejor = 0;
    for (let i = 1; i < pendientes.length; i++) {
      if (distanciaKm(actual, pendientes[i]!.punto) < distanciaKm(actual, pendientes[mejor]!.punto) - 1e-12) mejor = i;
    }
    const [elegida] = pendientes.splice(mejor, 1);
    orden.push(elegida!);
    actual = elegida!.punto;
  }
  // 2-opt: se prueba invertir cada tramo; si acorta el recorrido, se queda.
  let mejoro = true;
  let vueltas = 0;
  while (mejoro && vueltas++ < 100) {
    mejoro = false;
    for (let i = 0; i < orden.length - 1; i++) {
      for (let j = i + 1; j < orden.length; j++) {
        const candidato = [...orden.slice(0, i), ...orden.slice(i, j + 1).reverse(), ...orden.slice(j + 1)];
        if (largoDelRecorrido(salida, candidato) < largoDelRecorrido(salida, orden) - 1e-9) {
          orden.splice(0, orden.length, ...candidato);
          mejoro = true;
        }
      }
    }
  }
  return orden;
}

const MAX_PARADAS_POR_ENLACE = 10; // Google Maps admite hasta 9 puntos intermedios más el destino

export interface TramoDeRuta {
  desde: number;
  hasta: number;
  url: string;
}

/**
 * Enlaces para navegar el recorrido en Google Maps, que parte de donde está la persona. Si hay más paradas de las que
 * entran en un enlace (10), se reparten en tramos: cada tramo sigue donde terminó el anterior.
 */
export function enlacesDeNavegacion(paradas: { punto: Punto }[]): TramoDeRuta[] {
  const tramos: TramoDeRuta[] = [];
  const texto = (p: Punto): string => `${p.latitud},${p.longitud}`;
  for (let i = 0; i < paradas.length; i += MAX_PARADAS_POR_ENLACE) {
    const grupo = paradas.slice(i, i + MAX_PARADAS_POR_ENLACE);
    const destino = grupo[grupo.length - 1]!;
    const intermedias = grupo.slice(0, -1);
    const origen = i > 0 ? `&origin=${texto(paradas[i - 1]!.punto)}` : '';
    const url = `https://www.google.com/maps/dir/?api=1${origen}&destination=${texto(destino.punto)}&travelmode=driving${intermedias.length > 0 ? `&waypoints=${intermedias.map((p) => texto(p.punto)).join('%7C')}` : ''}`;
    tramos.push({ desde: i + 1, hasta: i + grupo.length, url });
  }
  return tramos;
}
