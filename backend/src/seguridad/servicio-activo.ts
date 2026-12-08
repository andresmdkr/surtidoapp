import type { Pool } from '../db/pool.js';

/**
 * Responde si el servicio de una distribuidora está activo (no suspendida ni dada de baja). Lo consulta cada
 * petición autenticada, por eso guarda la respuesta unos segundos: un corte desde el panel del dueño se aplica
 * al instante en este servidor (se invalida la caché) y, como máximo, en `ttlMs` en otra instancia.
 */
export class ControlDeServicio {
  private readonly cache = new Map<number, { activa: boolean; hasta: number }>();

  constructor(
    private readonly pool: Pool,
    private readonly ttlMs = 10_000,
  ) {}

  async estaActiva(distribuidoraId: number): Promise<boolean> {
    const ahora = Date.now();
    const guardada = this.cache.get(distribuidoraId);
    if (guardada && guardada.hasta > ahora) return guardada.activa;
    const { rows } = await this.pool.query<{ estado: string }>('SELECT estado FROM distribuidoras WHERE id = $1', [distribuidoraId]);
    const activa = rows[0]?.estado === 'activa';
    this.cache.set(distribuidoraId, { activa, hasta: ahora + this.ttlMs });
    return activa;
  }

  /** Descarta lo guardado de una distribuidora (o de todas) para que el próximo pedido consulte la base. */
  invalidar(distribuidoraId?: number): void {
    if (distribuidoraId === undefined) this.cache.clear();
    else this.cache.delete(distribuidoraId);
  }
}

export const MENSAJE_SIN_SERVICIO =
  'El servicio de tu distribuidora está suspendido o dado de baja. Comunicate con tu distribuidora o con SurtidoAPP para regularizarlo.';
