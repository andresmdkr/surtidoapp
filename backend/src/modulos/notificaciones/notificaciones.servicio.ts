import { logger } from '../../config/logger.js';
import type { Pool } from '../../db/pool.js';
import { conflicto, noEncontrado, prohibido } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { TipoNotificacion } from '../../servicios/notificaciones.js';
import { MUESTRAS_DE_AVISOS, type EstiloDeAviso } from '../../servicios/muestras-de-avisos.js';
import { describirErrorPush, type ServicioPush } from '../../servicios/push.js';
import { armarPagina, type Pagina } from '../../utilidades/esquemas.js';
import type { DatosSuscripcionPush, FiltrosNotificaciones } from './notificaciones.esquemas.js';

export interface Notificacion {
  id: number;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje: string | null;
  link: string | null;
  leida: boolean;
  creadoEn: Date;
}

/** Dispositivos por usuario: el más viejo se descarta al superar el límite. */
const MAX_DISPOSITIVOS = 10;

/** La bandeja de cada usuario (la campana) y la gestión de sus dispositivos para notificaciones push. Solo ve lo suyo. */
export class ServicioBandejaNotificaciones {
  constructor(
    private readonly pool: Pool,
    private readonly push: ServicioPush,
  ) {}

  async listar(actor: UsuarioAutenticado, f: FiltrosNotificaciones): Promise<Pagina<Notificacion> & { noLeidas: number }> {
    const soloNoLeidas = f.estado === 'no_leidas';
    const { rows } = await this.pool.query(
      `SELECT id, tipo, titulo, mensaje, link, leida, creado_en, COUNT(*) OVER() AS total
       FROM notificaciones WHERE usuario_id = $1 ${soloNoLeidas ? 'AND NOT leida' : ''}
       ORDER BY creado_en DESC, id DESC LIMIT $2 OFFSET $3`,
      [actor.id, f.limite, (f.pagina - 1) * f.limite],
    );
    const datos: Notificacion[] = rows.map((r) => ({ id: r.id, tipo: r.tipo, titulo: r.titulo, mensaje: r.mensaje, link: r.link, leida: r.leida, creadoEn: r.creado_en }));
    return { ...armarPagina(datos, rows[0] ? Number(rows[0].total) : 0, f.pagina, f.limite), noLeidas: await this.contar(actor) };
  }

  async contar(actor: UsuarioAutenticado): Promise<number> {
    const { rows } = await this.pool.query('SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = $1 AND NOT leida', [actor.id]);
    return Number(rows[0].n);
  }

  /** Marca una como leída. Una notificación de otro usuario se trata como inexistente. */
  async marcarLeida(actor: UsuarioAutenticado, id: number): Promise<void> {
    const { rowCount } = await this.pool.query('UPDATE notificaciones SET leida = TRUE WHERE id = $1 AND usuario_id = $2', [id, actor.id]);
    if (rowCount === 0) throw noEncontrado('La notificación');
  }

  async marcarTodasLeidas(actor: UsuarioAutenticado): Promise<number> {
    const { rowCount } = await this.pool.query('UPDATE notificaciones SET leida = TRUE WHERE usuario_id = $1 AND NOT leida', [actor.id]);
    return rowCount ?? 0;
  }

  configuracionPush(): { disponible: boolean; clavePublica: string | null; motivo: string | null } {
    return { disponible: this.push.disponible, clavePublica: this.push.clavePublica, motivo: this.push.motivoNoDisponible ?? null };
  }

  /**
   * Registra (o actualiza) un dispositivo para recibir push. Si ese dispositivo estaba registrado a nombre de otra
   * persona (se prestó el teléfono, otra cuenta en el mismo navegador), pasa a ser de quien lo registra ahora.
   */
  async suscribirPush(actor: UsuarioAutenticado, datos: DatosSuscripcionPush, userAgent: string | null): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth, user_agent) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET usuario_id = EXCLUDED.usuario_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
      [actor.id, datos.endpoint, datos.keys.p256dh, datos.keys.auth, userAgent?.slice(0, 300) ?? null],
    );
    await this.pool.query(
      `DELETE FROM push_suscripciones WHERE usuario_id = $1 AND id NOT IN (
         SELECT id FROM push_suscripciones WHERE usuario_id = $1 ORDER BY creado_en DESC, id DESC LIMIT ${MAX_DISPOSITIVOS})`,
      [actor.id],
    );
  }

  /**
   * Manda un aviso de prueba a los dispositivos de quien consulta, para comprobar de punta a punta que llegan (sirve para
   * descubrir si el problema es del servidor, del permiso del celular o del ahorro de batería). Los dispositivos que el
   * navegador ya no acepta se borran.
   */
  async probarPush(actor: UsuarioAutenticado, estilo: EstiloDeAviso = 'prueba'): Promise<{ dispositivos: number; enviados: number; vencidos: number; fallidos: number; detalle: string | null }> {
    // Los ejemplos de cada tipo de aviso («ver cómo se ve cada aviso») son solo para el administrador.
    if (estilo !== 'prueba' && actor.rol !== 'admin') throw prohibido('Solo el administrador puede mandar ejemplos de cada tipo de aviso.');
    if (!this.push.disponible) throw conflicto(this.push.motivoNoDisponible ?? 'Los avisos push no están activados en el servidor (faltan las claves VAPID).', 'PUSH_NO_DISPONIBLE');
    const { rows } = await this.pool.query<{ id: number; endpoint: string; p256dh: string; auth: string }>('SELECT id, endpoint, p256dh, auth FROM push_suscripciones WHERE usuario_id = $1', [actor.id]);
    if (rows.length === 0) throw conflicto('Todavía no activaste los avisos en ningún dispositivo de esta cuenta.', 'PUSH_SIN_DISPOSITIVOS');
    const muestra = MUESTRAS_DE_AVISOS[estilo];
    let enviados = 0;
    let fallidos = 0;
    let detalle: string | null = null;
    const vencidas: number[] = [];
    await Promise.all(
      rows.map(async (s) => {
        try {
          const resultado = await this.push.enviar({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { titulo: muestra.titulo, mensaje: muestra.mensaje, link: muestra.link, tag: 'prueba', estilo });
          if (resultado === 'expirada') vencidas.push(s.id);
          else enviados++;
        } catch (error) {
          fallidos++;
          detalle ??= describirErrorPush(error);
          logger.warn({ err: error, suscripcionId: s.id }, 'Falló el aviso de prueba');
        }
      }),
    );
    if (vencidas.length > 0) await this.pool.query('DELETE FROM push_suscripciones WHERE id = ANY($1::int[])', [vencidas]);
    return { dispositivos: rows.length, enviados, vencidos: vencidas.length, fallidos, detalle };
  }

  /** Quita un dispositivo; solo se pueden quitar los propios. */
  async desuscribirPush(actor: UsuarioAutenticado, endpoint: string): Promise<void> {
    await this.pool.query('DELETE FROM push_suscripciones WHERE endpoint = $1 AND usuario_id = $2', [endpoint, actor.id]);
  }
}
