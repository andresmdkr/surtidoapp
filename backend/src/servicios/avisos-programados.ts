import { logger } from '../config/logger.js';
import type { Pool } from '../db/pool.js';
import { formatearImporte } from '../utilidades/formato.js';
import { hoyArgentina } from '../dominio/fechas.js';
import type { ServicioPlataforma } from '../modulos/plataforma/plataforma.servicio.js';
import type { Notificador } from './notificaciones.js';

/** Cada comercio con deuda vencida recibe un recordatorio como máximo una vez por semana. */
const DIAS_ENTRE_RECORDATORIOS = 7;
/** Las notificaciones se conservan este tiempo; después se borran para que la tabla no crezca sin límite. */
const DIAS_DE_RETENCION = 90;

/**
 * Tareas que corren solas: recordatorio de deuda vencida (por la app y por email) y limpieza de notificaciones viejas.
 * Pensado para una sola instancia del servidor: si se corre más de una, el mismo recordatorio podría salir dos veces.
 */
export class ServicioAvisosProgramados {
  private temporizador: NodeJS.Timeout | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly notificaciones: Notificador,
    /** Cobro mensual del servicio a las distribuidoras (opcional: las pruebas lo omiten). */
    private readonly plataforma?: ServicioPlataforma,
  ) {}

  /** Avisa a los comercios con deuda vencida que no recibieron un recordatorio en la última semana. Devuelve cuántos avisó. */
  async avisarDeudasVencidas(): Promise<number> {
    const { rows } = await this.pool.query<{ id: number; distribuidora_id: number; nombre: string; vencido: string }>(
      `SELECT c.id, c.distribuidora_id, c.nombre, s.vencido
       FROM saldos_comercio s JOIN comercios c ON c.id = s.comercio_id JOIN distribuidoras d ON d.id = c.distribuidora_id
       WHERE c.activo AND d.estado = 'activa' AND s.vencido > 0
         AND NOT EXISTS (
           SELECT 1 FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id
           WHERE u.comercio_id = c.id AND n.tipo = 'deuda_vencida' AND n.creado_en > NOW() - make_interval(days => $1))
       ORDER BY c.distribuidora_id, c.id`,
      [DIAS_ENTRE_RECORDATORIOS],
    );

    const porDistribuidora = new Map<number, { cantidad: number; totalCent: number }>();
    for (const c of rows) {
      await this.notificaciones.notificar({
        distribuidoraId: c.distribuidora_id,
        tipo: 'deuda_vencida',
        titulo: 'Tenés una deuda vencida',
        mensaje: `Tu deuda vencida es de ${formatearImporte(c.vencido)}. Comunicate con la distribuidora para regularizarla.`,
        link: '/cuenta',
        destino: { comercioId: c.id },
        email: true,
      });
      const acumulado = porDistribuidora.get(c.distribuidora_id) ?? { cantidad: 0, totalCent: 0 };
      acumulado.cantidad += 1;
      acumulado.totalCent += Math.round(Number(c.vencido) * 100);
      porDistribuidora.set(c.distribuidora_id, acumulado);
    }

    // Un solo resumen para el personal de cobranzas, no uno por comercio.
    for (const [distribuidoraId, { cantidad, totalCent }] of porDistribuidora) {
      await this.notificaciones.notificar({
        distribuidoraId,
        tipo: 'deuda_vencida',
        titulo: cantidad === 1 ? '1 comercio con deuda vencida' : `${cantidad} comercios con deuda vencida`,
        mensaje: `Total vencido: ${formatearImporte(totalCent / 100)}. Ya se les mandó un recordatorio.`,
        link: '/cobranzas',
        destino: { permiso: 'cuenta:ver_todas' },
      });
    }
    return rows.length;
  }

  /** Borra las notificaciones más viejas que el período de retención. */
  async purgarAntiguas(): Promise<number> {
    const { rowCount } = await this.pool.query('DELETE FROM notificaciones WHERE creado_en < NOW() - make_interval(days => $1)', [DIAS_DE_RETENCION]);
    return rowCount ?? 0;
  }

  /** Arranca las tareas: una primera pasada al minuto de iniciar y luego cada `cadaMs` (6 horas por defecto). */
  iniciar(cadaMs = 6 * 60 * 60 * 1000): void {
    if (this.temporizador) return;
    const pasada = async (): Promise<void> => {
      try {
        const avisados = await this.avisarDeudasVencidas();
        const purgadas = await this.purgarAntiguas();
        const hoy = hoyArgentina(new Date());
        const cuotas = (await this.plataforma?.generarCobros(hoy)) ?? 0;
        const enMora = (await this.plataforma?.avisarMora(hoy)) ?? 0;
        logger.info({ avisados, purgadas, cuotas, enMora }, 'Tareas programadas ejecutadas');
      } catch (error) {
        logger.error({ err: error }, 'Falló una tarea programada');
      }
    };
    const primera = setTimeout(() => {
      void pasada();
      this.temporizador = setInterval(() => void pasada(), cadaMs);
      this.temporizador.unref();
    }, 60_000);
    primera.unref();
    this.temporizador = primera;
  }

  detener(): void {
    if (this.temporizador) {
      clearTimeout(this.temporizador);
      clearInterval(this.temporizador);
      this.temporizador = null;
    }
  }
}
