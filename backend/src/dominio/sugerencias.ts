/**
 * «Pedido sugerido»: a partir de lo que un comercio pidió antes, qué productos probablemente le toca volver a pedir y en qué
 * cantidad. Es estadística simple y explicable (sin modelos de aprendizaje): para cada producto se mira cada cuántos días lo
 * compra y hace cuántos días lo compró por última vez; si ya pasó casi todo su ritmo habitual, se sugiere.
 */

export interface PedidoHistorico {
  /** Día del pedido, aaaa-mm-dd. */
  fecha: string;
  lineas: { productoId: number; cantidad: number }[];
}

export interface Sugerencia {
  productoId: number;
  /** Cantidad típica por pedido (la mediana de lo que pidió las veces anteriores). */
  cantidad: number;
  /** En cuántos pedidos lo pidió. */
  veces: number;
  /** Cada cuántos días lo pide (la mediana de los días entre un pedido y el siguiente). */
  cadaDias: number;
  /** Hace cuántos días lo pidió por última vez. */
  hace: number;
  /** hace / cadaDias: 1 = justo cuando le tocaba; más de 1 = ya se pasó. */
  puntaje: number;
}

/** Con menos pedidos que estos no hay historia suficiente para sugerir nada. */
export const MINIMO_DE_PEDIDOS = 3;
/** Se sugiere cuando ya pasó este tanto de su ritmo habitual (0,8 = al 80 % del tiempo que suele tardar). */
export const UMBRAL_DE_RITMO = 0.8;
/** Si pasó más de este múltiplo de su ritmo sin pedirlo, se considera que dejó de comprarlo. */
const MULTIPLO_DE_ABANDONO = 4;
export const MAXIMO_DE_SUGERENCIAS = 15;

const MS_DIA = 86_400_000;
const dias = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA);

function mediana(valores: number[]): number {
  const ordenados = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 1 ? ordenados[medio]! : (ordenados[medio - 1]! + ordenados[medio]!) / 2;
}

export function calcularSugerencias(pedidos: PedidoHistorico[], hoy: string): Sugerencia[] {
  if (pedidos.length < MINIMO_DE_PEDIDOS) return [];
  const porProducto = new Map<number, { fechas: Set<string>; cantidades: number[] }>();
  for (const pedido of pedidos) {
    const sumadas = new Map<number, number>();
    for (const l of pedido.lineas) sumadas.set(l.productoId, (sumadas.get(l.productoId) ?? 0) + l.cantidad);
    for (const [productoId, cantidad] of sumadas) {
      const actual = porProducto.get(productoId) ?? { fechas: new Set<string>(), cantidades: [] };
      actual.fechas.add(pedido.fecha);
      actual.cantidades.push(cantidad);
      porProducto.set(productoId, actual);
    }
  }

  const sugerencias: Sugerencia[] = [];
  for (const [productoId, { fechas, cantidades }] of porProducto) {
    const veces = cantidades.length;
    // Tiene que ser un producto habitual: tres veces o más, o la mitad de sus pedidos (con al menos dos).
    if (!(veces >= 3 || (veces >= 2 && veces / pedidos.length >= 0.5))) continue;
    const dias_ordenados = [...fechas].sort();
    const intervalos = dias_ordenados.slice(1).map((f, i) => dias(dias_ordenados[i]!, f)).filter((d) => d > 0);
    if (intervalos.length === 0) continue; // siempre lo pidió el mismo día: no hay ritmo que medir
    const cadaDias = Math.max(1, Math.round(mediana(intervalos)));
    const hace = Math.max(0, dias(dias_ordenados.at(-1)!, hoy));
    const puntaje = hace / cadaDias;
    if (puntaje < UMBRAL_DE_RITMO || puntaje > MULTIPLO_DE_ABANDONO) continue;
    sugerencias.push({ productoId, cantidad: Math.max(1, Math.round(mediana(cantidades))), veces, cadaDias, hace, puntaje: Math.round(puntaje * 100) / 100 });
  }
  return sugerencias.sort((a, b) => b.puntaje - a.puntaje || b.veces - a.veces || a.productoId - b.productoId).slice(0, MAXIMO_DE_SUGERENCIAS);
}
