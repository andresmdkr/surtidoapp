import type { ParadaDeReparto, Punto } from '../../../api/mapas';
import { ordenarRecorrido } from '../../../utilidades/recorrido';
import { obtenerUbicacionActual } from '../../../utilidades/ubicacionActual';

export type ParadaConLugar = ParadaDeReparto & { comercio: { ubicacion: Punto } };
export const tieneLugar = (p: ParadaDeReparto): p is ParadaConLugar => p.comercio.ubicacion !== null;

/** Ordena las paradas para recorrer el menor camino desde el depósito; las que no tienen lugar en el mapa van al final. */
export function sugerir(salida: Punto | null, paradas: ParadaDeReparto[]): ParadaDeReparto[] {
  const conLugar = paradas.filter(tieneLugar);
  const porId = new Map(conLugar.map((p) => [p.pedidoId, p]));
  const orden = ordenarRecorrido(salida, conLugar.map((p) => ({ id: p.pedidoId, punto: p.comercio.ubicacion })));
  return [...orden.map((o) => porId.get(o.id)!), ...paradas.filter((p) => !tieneLugar(p))];
}

/** Aplica el orden que la persona armó a mano; lo que no estaba en ese orden (pedidos nuevos) va al final, en el orden sugerido. */
export function aplicarOrdenManual(sugeridas: ParadaDeReparto[], manual: number[] | null): ParadaDeReparto[] {
  if (!manual) return sugeridas;
  const porId = new Map(sugeridas.map((p) => [p.pedidoId, p]));
  const primeras = manual.flatMap((id) => (porId.has(id) ? [porId.get(id)!] : []));
  return [...primeras, ...sugeridas.filter((p) => !manual.includes(p.pedidoId))];
}

/** Dónde está la persona ahora; si no se puede saber, el motivo (y el orden se arma desde el depósito). */
export async function dondeEstoy(): Promise<{ origen: Punto | null; problema: string | null }> {
  try {
    return { origen: await obtenerUbicacionActual(), problema: null };
  } catch (e) {
    return { origen: null, problema: e instanceof Error ? e.message : 'No se pudo saber dónde estás.' };
  }
}

/** Cambia de lugar dos paradas vecinas; null si no se puede (la parada no está o ya está en el borde). */
export function intercambiar(ids: number[], id: number, delta: -1 | 1): number[] | null {
  const copia = [...ids];
  const i = copia.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= copia.length) return null;
  [copia[i], copia[j]] = [copia[j]!, copia[i]!];
  return copia;
}
