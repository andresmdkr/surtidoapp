/**
 * Cómo se dibuja un producto que no tiene foto: qué envase, qué medida y de qué color.
 * Todo se deduce del NOMBRE del producto («Coca-Cola 2,25 L», «Alfajor Guaymallén x 24»…). Así sirve para cualquier
 * producto que cargue una distribuidora y no hace falta guardar nada nuevo en la base.
 */

export type Envase = 'botella' | 'lata' | 'carton' | 'paquete' | 'caja';

const VOLUMEN = /\d+(?:[.,]\d+)?\s?(?:l|ml|cc)\b/i;
const PESO = /\d+(?:[.,]\d+)?\s?(?:kg|g|gr)\b/i;
const UNIDADES = /\bx\s?\d+\b/i;

/**
 * El envase según el nombre. Primero lo que el nombre dice («lata», «brik»); si no dice nada, la medida:
 * litros o mililitros → botella, kilos o gramos → paquete. Lo que no tiene medida (o viene «x 24») es una caja.
 */
export function tipoDeEnvase(nombre: string): Envase {
  if (/\blatas?\b/i.test(nombre)) return 'lata';
  if (/\bbrik\b/i.test(nombre)) return 'carton';
  if (VOLUMEN.test(nombre)) return 'botella';
  if (PESO.test(nombre)) return 'paquete';
  return 'caja';
}

/** La medida que figura en el nombre, tal como está escrita: «2,25 L», «500 g», «x 24». Si no tiene, texto vacío. */
export function medidaDe(nombre: string): string {
  const encontrada = VOLUMEN.exec(nombre) ?? PESO.exec(nombre) ?? UNIDADES.exec(nombre);
  return encontrada ? encontrada[0] : '';
}

/** La primera palabra del nombre, que es lo que se escribe en la etiqueta del dibujo («Coca-Cola», «Yerba», «Alfajor»). */
export function primeraPalabra(nombre: string): string {
  return (nombre.trim().split(/\s+/)[0] ?? '').slice(0, 11);
}

/** Los tres tonos de un dibujo: el fondo suave del recuadro, el color del envase y uno más oscuro para la tapa y los detalles. */
export interface ColorDeEnvase {
  fondo: string;
  principal: string;
  oscuro: string;
}

export const PALETA: ColorDeEnvase[] = [
  { fondo: '#e8eeff', principal: '#4b7bec', oscuro: '#2c55b8' }, // azul
  { fondo: '#fdecec', principal: '#e5646a', oscuro: '#b23d43' }, // rojo
  { fondo: '#e6f4ec', principal: '#3aa76d', oscuro: '#1f7a47' }, // verde
  { fondo: '#fdf3e1', principal: '#e3a73a', oscuro: '#a9761a' }, // ámbar
  { fondo: '#efeafd', principal: '#8467e6', oscuro: '#5a3fb8' }, // violeta
  { fondo: '#e2f5f4', principal: '#33ada5', oscuro: '#1b7d77' }, // turquesa
  { fondo: '#fde8f1', principal: '#e2649a', oscuro: '#b03b6e' }, // rosa
  { fondo: '#fdeee3', principal: '#ea8442', oscuro: '#b85b1f' }, // naranja
];

/**
 * El color de un producto. No es al azar: se calcula con las letras del nombre, así el mismo producto tiene siempre el
 * mismo color (en el catálogo, en el pedido y en cualquier computadora).
 */
export function colorDe(nombre: string): ColorDeEnvase {
  let numero = 0;
  for (const letra of nombre) numero = (numero * 31 + (letra.codePointAt(0) ?? 0)) % 1_000_000;
  return PALETA[numero % PALETA.length]!;
}
