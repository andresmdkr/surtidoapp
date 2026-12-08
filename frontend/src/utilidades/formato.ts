/** Formatos de la interfaz: pesos argentinos, fechas dd/mm/aaaa y textos en español rioplatense. */

const ZONA_HORARIA = 'America/Argentina/Buenos_Aires';

const numeroEntero = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const numeroConCentavos = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numeroUnDecimal = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * `$1.234.567` (sin centavos) o `$1.234,50` (con `centavos`). Acepta números o los strings
 * numéricos que devuelve la API. Los negativos salen como `-$1.234`.
 */
export function formatearMoneda(valor: number | string, opciones: { centavos?: boolean } = {}): string {
  const numero = typeof valor === 'string' ? Number(valor) : valor;
  if (!Number.isFinite(numero)) return '—';
  const formato = opciones.centavos ? numeroConCentavos : numeroEntero;
  const texto = formato.format(Math.abs(numero));
  // Evita mostrar "-$0" cuando el redondeo da cero.
  const negativo = numero < 0 && /[1-9]/.test(texto);
  return `${negativo ? '-' : ''}$${texto}`;
}

/**
 * Importe de una cuenta corriente o de un pago: muestra los centavos solo cuando los hay.
 * `$54.420` (y no `$54.420,00`), pero `$16.115,70` se ve completo. Así se lee igual que en el resto de la aplicación.
 */
export function formatearImporte(valor: number | string): string {
  const numero = Number(valor);
  return formatearMoneda(numero, { centavos: !Number.isInteger(numero) });
}

/** Importes grandes abreviados: `$29,1 M` (millones). Debajo del millón usa el formato normal. */
export function formatearMillones(valor: number | string): string {
  const numero = typeof valor === 'string' ? Number(valor) : valor;
  if (!Number.isFinite(numero)) return '—';
  if (Math.abs(numero) < 1_000_000) return formatearMoneda(numero);
  return `${numero < 0 ? '-' : ''}$${numeroUnDecimal.format(Math.abs(numero) / 1_000_000)} M`;
}

/** Fecha `dd/mm/aaaa`. Una fecha 'aaaa-mm-dd' se convierte sin tocar la zona horaria; un instante se pasa a hora argentina. */
export function formatearFecha(valor: string | Date): string {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [anio, mes, dia] = valor.split('-');
    return `${dia}/${mes}/${anio}`;
  }
  const fecha = typeof valor === 'string' ? new Date(valor) : valor;
  if (Number.isNaN(fecha.getTime())) return '—';
  const partes = partesEnArgentina(fecha);
  return `${partes.day}/${partes.month}/${partes.year}`;
}

/** Fecha y hora `dd/mm/aaaa hh:mm` en hora argentina. */
export function formatearFechaHora(valor: string | Date): string {
  const fecha = typeof valor === 'string' ? new Date(valor) : valor;
  if (Number.isNaN(fecha.getTime())) return '—';
  const p = partesEnArgentina(fecha);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

function partesEnArgentina(fecha: Date): Record<string, string> {
  const partes = new Intl.DateTimeFormat('es-AR', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  return Object.fromEntries(partes.map((p) => [p.type, p.value]));
}

/** Saludo según la hora (hora argentina). */
export function saludoSegunHora(ahora: Date = new Date()): string {
  const hora = Number(partesEnArgentina(ahora).hour);
  if (hora < 6) return 'Buenas noches'; // la madrugada todavía es "de noche"
  if (hora < 12) return 'Buenos días';
  if (hora < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

/** Primer nombre de una persona: "Martín Rojas" → "Martín". */
export function primerNombre(nombreCompleto: string): string {
  return nombreCompleto.trim().split(/\s+/)[0] ?? '';
}

/** Iniciales para el avatar: "Martín Rojas" → "MR". */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  const letras = palabras.length > 1 ? [palabras[0], palabras[palabras.length - 1]] : [palabras[0]];
  return letras.map((p) => p?.[0] ?? '').join('').toUpperCase();
}

export const ETIQUETA_ROL = {
  admin: 'Administrador',
  administrativo: 'Administrativo',
  vendedor: 'Vendedor',
  preventista: 'Preventista',
  deposito: 'Depósito',
  repartidor: 'Repartidor',
  comercio: 'Comercio',
  dueno: 'Dueño de SurtidoAPP',
} as const;

/**
 * Lee un importe escrito por una persona ("1234,5", "1.234,50", "$ 1234.5") y lo devuelve como string con
 * punto decimal y 2 decimales ("1234.50"), o null si no es un importe válido.
 */
export function parsearImporte(texto: string): string | null {
  let limpio = texto.replace(/[$\s]/g, '');
  if (limpio === '') return null;
  if (limpio.includes(',')) limpio = limpio.replace(/\./g, '').replace(',', '.'); // 1.234,50 → 1234.50
  else if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) limpio = limpio.replace(/\./g, ''); // 1.234.567 → 1234567
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(limpio)) return null;
  return Number(limpio).toFixed(2);
}

/** "Caja x 12" (o solo "Unidad" cuando se vende suelto). */
export function describirPresentacion(unidad: string, unidadesPorBulto: number): string {
  const nombre = unidad.charAt(0).toUpperCase() + unidad.slice(1);
  return unidadesPorBulto > 1 ? `${nombre} x ${unidadesPorBulto}` : nombre;
}

const PLURAL_UNIDAD: Record<string, string> = { unidad: 'unidades', caja: 'cajas', bulto: 'bultos', pack: 'packs', display: 'displays' };

/** Nombre de la unidad de venta según la cantidad: (1, 'pack') → "pack"; (6, 'pack') → "packs". */
export function nombreDeUnidad(unidad: string, cantidad: number): string {
  return Math.abs(cantidad) === 1 ? unidad : (PLURAL_UNIDAD[unidad] ?? `${unidad}s`);
}

/** Alícuota de IVA para mostrar: 21 → "21 %", 10.5 → "10,5 %". */
export function formatearAlicuota(alicuota: number): string {
  return `${String(alicuota).replace('.', ',')} %`;
}
