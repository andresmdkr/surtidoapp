/** Generador pseudoaleatorio determinista (mulberry32): la misma semilla da siempre los mismos datos. */
export interface Prng {
  siguiente(): number;
  entero(min: number, max: number): number;
  probabilidad(p: number): boolean;
  elegir<T>(items: readonly T[]): T;
  elegirPonderado<T>(items: readonly T[], pesos: readonly number[]): T;
  mezclar<T>(items: readonly T[]): T[];
}

export function crearPrng(semilla: number): Prng {
  let estado = semilla >>> 0;
  const siguiente = (): number => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entero = (min: number, max: number): number => min + Math.floor(siguiente() * (max - min + 1));
  return {
    siguiente,
    entero,
    probabilidad: (p) => siguiente() < p,
    elegir: (items) => items[entero(0, items.length - 1)]!,
    elegirPonderado: (items, pesos) => {
      const total = pesos.reduce((a, b) => a + b, 0);
      let punto = siguiente() * total;
      for (let i = 0; i < items.length; i++) {
        punto -= pesos[i]!;
        if (punto < 0) return items[i]!;
      }
      return items[items.length - 1]!;
    },
    mezclar: (items) => {
      const copia = [...items];
      for (let i = copia.length - 1; i > 0; i--) {
        const j = entero(0, i);
        [copia[i], copia[j]] = [copia[j]!, copia[i]!];
      }
      return copia;
    },
  };
}
