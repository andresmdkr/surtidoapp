import { centavosAPesos, pesosACentavos } from './iva.js';

/** Condiciones frente al IVA que maneja el sistema. */
export type CondicionIva = 'responsable_inscripto' | 'monotributo' | 'exento' | 'consumidor_final';
export type TipoFactura = 'A' | 'B' | 'C';

/** Código de comprobante de ARCA (tabla de tipos de comprobante del WSFE). */
export const CODIGO_COMPROBANTE: Record<TipoFactura, number> = { A: 1, B: 6, C: 11 };

/** Código de la nota de crédito que anula una factura de cada tipo. */
export const CODIGO_NOTA_CREDITO: Record<TipoFactura, number> = { A: 3, B: 8, C: 13 };

/** Código de "condición frente al IVA del receptor" (RG 5616). */
export const CODIGO_CONDICION_IVA: Record<CondicionIva, number> = { responsable_inscripto: 1, exento: 4, consumidor_final: 5, monotributo: 6 };

/** Código de alícuota de IVA del WSFE. */
const CODIGO_ALICUOTA: Record<string, number> = { '0': 3, '2.5': 9, '5': 8, '10.5': 4, '21': 5, '27': 6 };

export const codigoAlicuota = (alicuota: number): number => {
  const codigo = CODIGO_ALICUOTA[String(alicuota)];
  if (codigo === undefined) throw new Error(`La alícuota de IVA ${alicuota} % no está soportada por ARCA`);
  return codigo;
};

/**
 * Qué factura corresponde. El responsable inscripto emite A a otro responsable inscripto o monotributista, y B al
 * resto (consumidor final, exentos). El monotributista siempre emite C. Un emisor exento no factura desde el sistema
 * (null): su caso se define con la distribuidora real y el contador.
 */
export function tipoDeFactura(emisor: CondicionIva, receptor: CondicionIva): TipoFactura | null {
  if (emisor === 'monotributo') return 'C';
  if (emisor !== 'responsable_inscripto') return null;
  return receptor === 'responsable_inscripto' || receptor === 'monotributo' ? 'A' : 'B';
}

export interface LineaFactura {
  alicuotaIva: number;
  /** Importes en centavos. */
  neto: number;
  iva: number;
}

export interface DesgloseIva {
  alicuota: number;
  baseImponible: number;
  importe: number;
}

/** Agrupa las líneas del pedido por alícuota, como lo pide ARCA. */
export function desglosarIva(lineas: readonly LineaFactura[]): DesgloseIva[] {
  const porAlicuota = new Map<number, DesgloseIva>();
  for (const l of lineas) {
    const actual = porAlicuota.get(l.alicuotaIva) ?? { alicuota: l.alicuotaIva, baseImponible: 0, importe: 0 };
    actual.baseImponible += l.neto;
    actual.importe += l.iva;
    porAlicuota.set(l.alicuotaIva, actual);
  }
  return [...porAlicuota.values()].sort((a, b) => a.alicuota - b.alicuota);
}

/** Número de comprobante como se lee en la factura: 0001-00000012. */
export const numeroDeComprobante = (puntoVenta: number, numero: number): string => `${String(puntoVenta).padStart(4, '0')}-${String(numero).padStart(8, '0')}`;

export const soloDigitos = (cuit: string): string => cuit.replace(/\D/g, '');

export interface DatosQr {
  fecha: string; // aaaa-mm-dd
  cuitEmisor: string;
  puntoVenta: number;
  tipoComprobante: number;
  numero: number;
  importe: string;
  tipoDocReceptor: number;
  nroDocReceptor: string;
  cae: string;
}

/**
 * Contenido del código QR de la factura (RG 4291): una URL de ARCA con los datos del comprobante en JSON codificado
 * en base64. Quien lo escanea puede verificar la factura en el sitio de ARCA.
 */
export function urlDeQr(d: DatosQr): string {
  const datos = {
    ver: 1,
    fecha: d.fecha,
    cuit: Number(soloDigitos(d.cuitEmisor)),
    ptoVta: d.puntoVenta,
    tipoCmp: d.tipoComprobante,
    nroCmp: d.numero,
    importe: Number(d.importe),
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: d.tipoDocReceptor,
    nroDocRec: Number(d.nroDocReceptor),
    tipoCodAut: 'E',
    codAut: Number(d.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

/** Importe en pesos con 2 decimales a partir de centavos. */
export const aPesos = (centavos: number): string => centavosAPesos(centavos);
export const aCentavos = (pesos: string | number): number => pesosACentavos(pesos);
