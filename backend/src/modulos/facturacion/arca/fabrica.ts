import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { env } from '../../../config/env.js';
import type { Pool } from '../../../db/pool.js';
import { hoyArgentina } from '../../../dominio/fechas.js';
import { EmisorSimulado } from './emisor-simulado.js';
import { ErrorArca, type EmisorArca } from './tipos.js';
import { EmisorReal } from './wsfe.js';

export interface EmisorDeDistribuidora {
  id: number;
  cuit: string | null;
  ambienteArca: 'homologacion' | 'produccion';
}

/** Cómo se arma el emisor de una distribuidora. Las pruebas la reemplazan por una propia. */
export type FabricaEmisor = (distribuidora: EmisorDeDistribuidora) => EmisorArca;

const URLS = {
  homologacion: { wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx' },
  produccion: { wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' },
} as const;

export interface ProveedorArca {
  /** CUIT del certificado de SurtidoAPP: es a quien cada distribuidora delega el servicio en ARCA. */
  cuit: string | null;
  /** Nombre (CN) del certificado, el que se elige como «representante» en la delegación. */
  nombre: string | null;
  venceEn: string | null;
}

/** Datos públicos del certificado del proveedor, para guiar a la distribuidora en la delegación. null si no hay certificado configurado. */
export function infoProveedorArca(): ProveedorArca | null {
  if (env.ARCA_MODO === 'simulado' || !env.ARCA_CERT_PATH) return null;
  try {
    const x = new X509Certificate(readFileSync(path.resolve(import.meta.dirname, '../../../../..', env.ARCA_CERT_PATH), 'utf8'));
    const campo = (clave: string): string | null => new RegExp(`(?:^|\n)${clave}=([^\n]+)`).exec(x.subject)?.[1] ?? null;
    const serie = campo('serialNumber');
    return { cuit: serie?.match(/\d{11}/)?.[0] ?? null, nombre: campo('CN'), venceEn: new Date(x.validTo).toISOString().slice(0, 10) };
  } catch {
    return null;
  }
}

/** Emisor según la configuración: simulado, o ARCA real con el certificado indicado en el .env. */
export function crearFabricaEmisor(pool: Pool): FabricaEmisor {
  return (d) => {
    if (env.ARCA_MODO === 'simulado') return new EmisorSimulado(pool, d.id, () => hoyArgentina(new Date()));
    if (!env.ARCA_CERT_PATH || !env.ARCA_KEY_PATH) throw new ErrorArca('CONFIGURACION', 'Faltan ARCA_CERT_PATH y ARCA_KEY_PATH en la configuración del servidor.');
    if (!d.cuit) throw new ErrorArca('CONFIGURACION', 'La distribuidora no tiene CUIT cargado.');
    const leer = (ruta: string): string => readFileSync(path.resolve(import.meta.dirname, '../../../../..', ruta), 'utf8');
    const urls = URLS[d.ambienteArca];
    return new EmisorReal({
      urlWsfe: urls.wsfe,
      cuit: d.cuit.replace(/\D/g, ''),
      wsaa: { pool, ambiente: d.ambienteArca, url: urls.wsaa, certificadoPem: leer(env.ARCA_CERT_PATH), clavePem: leer(env.ARCA_KEY_PATH), servicio: 'wsfe' },
    });
  };
}
