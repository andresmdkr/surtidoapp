import type { Tabla } from './reportes.servicio.js';

const numeroEs = new Intl.NumberFormat('es-AR', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
const enteroEs = new Intl.NumberFormat('es-AR', { useGrouping: false, maximumFractionDigits: 0 });
const SEPARADOR = ';';
/** Marca de orden de bytes UTF-8: sin ella Excel no reconoce los acentos. */
const BOM = String.fromCharCode(0xfeff);

/**
 * Protege contra la "inyección de fórmulas": si un texto empieza con = + - @ (o tabulación/retorno), Excel lo
 * ejecutaría como fórmula al abrir el archivo. Se antepone una comilla simple para que se lea como texto.
 */
function celdaTexto(valor: string): string {
  const seguro = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

function celda(valor: string | number | null | undefined, tipo: Tabla['columnas'][number]['tipo']): string {
  if (valor === null || valor === undefined || valor === '') return '';
  if (tipo === 'texto') return celdaTexto(String(valor));
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return celdaTexto(String(valor));
  // Coma decimal y sin separador de miles: es lo que Excel en español (Argentina) interpreta como número.
  return tipo === 'entero' ? enteroEs.format(numero) : numeroEs.format(numero);
}

/** Tabla como CSV para Excel: UTF-8 con BOM (acentos), separador `;` y coma decimal. */
export function tablaACsv(tabla: Tabla): string {
  const lineas = [tabla.columnas.map((c) => celdaTexto(c.titulo)).join(SEPARADOR)];
  for (const fila of tabla.filas) lineas.push(tabla.columnas.map((c) => celda(fila[c.clave], c.tipo)).join(SEPARADOR));
  if (tabla.totales) lineas.push(tabla.columnas.map((c, i) => (i === 0 && tabla.totales![c.clave] === undefined ? 'Total' : celda(tabla.totales![c.clave], c.tipo))).join(SEPARADOR));
  return `${BOM}${lineas.join('\r\n')}\r\n`;
}
