import { createHash } from 'node:crypto';
import type { Pool } from '../../../db/pool.js';
import { sumarDias } from '../../../dominio/fechas.js';
import type { ComprobanteConsultado, EmisorArca, EstadoArca, ResultadoCae, SolicitudCae } from './tipos.js';

/**
 * Reemplazo de ARCA para desarrollo y demostraciones sin conexión: numera correlativamente (a partir de las facturas
 * ya guardadas como `simulado`) y entrega un CAE ficticio de 14 dígitos. Los comprobantes que salen de acá NO son
 * válidos ante ARCA: el PDF lo aclara.
 */
export class EmisorSimulado implements EmisorArca {
  readonly modo = 'simulado' as const;
  readonly ambiente = 'simulado' as const;

  constructor(
    private readonly pool: Pool,
    private readonly distribuidoraId: number,
    private readonly hoy: () => string,
  ) {}

  async estado(): Promise<EstadoArca> {
    return { modo: 'simulado', ambiente: 'simulado', servidores: null };
  }

  async puntosDeVenta(): Promise<number[]> {
    const { rows } = await this.pool.query<{ punto_venta: number | null }>('SELECT punto_venta FROM distribuidoras WHERE id = $1', [this.distribuidoraId]);
    return rows[0]?.punto_venta ? [rows[0].punto_venta] : [];
  }

  async ultimoAutorizado(puntoVenta: number, tipoComprobante: number): Promise<number> {
    const { rows } = await this.pool.query(
      `SELECT COALESCE(MAX(numero), 0) AS n FROM facturas
       WHERE distribuidora_id = $1 AND ambiente = 'simulado' AND punto_venta = $2 AND es_nota_credito = ($3::int IN (3, 8, 13))
         AND tipo = CASE WHEN $3::int IN (1, 3) THEN 'A' WHEN $3::int IN (6, 8) THEN 'B' ELSE 'C' END`,
      [this.distribuidoraId, puntoVenta, tipoComprobante],
    );
    return Number(rows[0].n);
  }

  async solicitarCae(s: SolicitudCae): Promise<ResultadoCae> {
    const huella = createHash('sha256').update(`${this.distribuidoraId}|${s.puntoVenta}|${s.tipoComprobante}|${s.numero}|${s.total}`).digest('hex');
    const cae = BigInt(`0x${huella.slice(0, 12)}`).toString().padStart(14, '7').slice(0, 14);
    return { aprobado: true, cae, vencimientoCae: sumarDias(this.hoy(), 10), mensajes: [] };
  }

  async consultar(): Promise<ComprobanteConsultado | null> {
    return null;
  }
}
