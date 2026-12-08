/** Cálculo de precios nuevos para la actualización masiva. Todo se hace en centavos enteros (nunca con decimales sueltos). */

export type ModoAjuste = 'aumentar_pct' | 'bajar_pct' | 'sumar' | 'restar';
export type SentidoRedondeo = 'cercano' | 'arriba' | 'abajo';

export interface Ajuste {
  modo: ModoAjuste;
  /** Porcentaje o monto en pesos (siempre positivo; el modo dice si suma o resta). */
  valor: number;
}

export interface Redondeo {
  /** Múltiplo en pesos al que se redondea (10, 50, 100…). 0 = sin redondeo (solo centavos). */
  paso: number;
  sentido: SentidoRedondeo;
}

export const MODOS_AJUSTE: { id: ModoAjuste; etiqueta: string }[] = [
  { id: 'aumentar_pct', etiqueta: 'Aumentar un porcentaje' },
  { id: 'bajar_pct', etiqueta: 'Bajar un porcentaje' },
  { id: 'sumar', etiqueta: 'Sumar un monto fijo' },
  { id: 'restar', etiqueta: 'Restar un monto fijo' },
];

export const PASOS_REDONDEO = [0, 10, 50, 100, 500, 1000] as const;

/** «12,5» o «12.5» → 12.5. Devuelve null si no es un número válido (o es negativo). */
export function parsearNumero(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null;
  return Number(limpio);
}

/** Precio escrito por una persona («1500», «1500,5») → string con 2 decimales, o null si no sirve (cero, negativo, más de 2 decimales). */
export function normalizarPrecio(texto: string): string | null {
  const limpio = texto.trim().replace(',', '.');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(limpio)) return null;
  const centavos = Math.round(Number(limpio) * 100);
  return centavos > 0 ? (centavos / 100).toFixed(2) : null;
}

const aCentavos = (precio: string): number => Math.round(Number(precio) * 100);
const aPrecio = (centavos: number): string => (centavos / 100).toFixed(2);

/** Precio nuevo (como «1234.50») a partir del actual, con el ajuste y el redondeo elegidos. */
export function calcularPrecioNuevo(precioActual: string, ajuste: Ajuste, redondeo: Redondeo): string {
  const actual = aCentavos(precioActual);
  let bruto: number;
  switch (ajuste.modo) {
    case 'aumentar_pct':
      bruto = actual * (1 + ajuste.valor / 100);
      break;
    case 'bajar_pct':
      bruto = actual * (1 - ajuste.valor / 100);
      break;
    case 'sumar':
      bruto = actual + ajuste.valor * 100;
      break;
    case 'restar':
      bruto = actual - ajuste.valor * 100;
      break;
  }
  let centavos = Math.round(bruto);
  if (redondeo.paso > 0) {
    const paso = redondeo.paso * 100;
    const cociente = centavos / paso;
    centavos = (redondeo.sentido === 'arriba' ? Math.ceil(cociente) : redondeo.sentido === 'abajo' ? Math.floor(cociente) : Math.round(cociente)) * paso;
  }
  return aPrecio(Math.max(centavos, 0));
}

/** Variación porcentual entre dos precios («1000.00» → «1100.00» = 10). */
export function variacionPorcentual(actual: string, nuevo: string): number {
  const a = aCentavos(actual);
  return a === 0 ? 0 : ((aCentavos(nuevo) - a) / a) * 100;
}

/** Texto corto que queda en la auditoría: «Aumento 10 % · redondeo a $100 hacia arriba». */
export function describirAjuste(ajuste: Ajuste, redondeo: Redondeo): string {
  const valor = String(ajuste.valor).replace('.', ',');
  const base = { aumentar_pct: `Aumento ${valor} %`, bajar_pct: `Baja ${valor} %`, sumar: `Suma de $${valor}`, restar: `Resta de $${valor}` }[ajuste.modo];
  const sentido = { cercano: 'al más cercano', arriba: 'hacia arriba', abajo: 'hacia abajo' }[redondeo.sentido];
  return redondeo.paso > 0 ? `${base} · redondeo a $${redondeo.paso} ${sentido}` : base;
}
