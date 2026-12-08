import { logger } from '../config/logger.js';
import type { Pool } from '../db/pool.js';
import { permisosDe, ROLES, type Permiso, type Rol } from '../seguridad/permisos.js';
import type { ServicioCorreo } from './correo.js';
import { describirErrorPush, type ServicioPush } from './push.js';
import type { TiempoReal } from './tiempo-real.js';

export type TipoNotificacion =
  | 'pedido_nuevo'
  | 'pedido_estado'
  | 'pedido_cancelado'
  | 'pedido_a_revisar'
  | 'pedido_para_preparar'
  | 'pedido_para_repartir'
  | 'pedido_en_camino'
  | 'pedido_proximo'
  | 'pedido_reparto_detenido'
  | 'comercio_asignado'
  | 'stock_bajo'
  | 'pago_registrado'
  | 'pago_anulado'
  | 'deuda_vencida'
  | 'factura_emitida'
  | 'factura_anulada'
  | 'cobro_servicio'
  | 'cobro_servicio_vencido';

/** A quién le llega: se combinan todos los criterios dentro de una misma distribuidora. */
export interface Destino {
  /** Usuarios puntuales. */
  usuarioIds?: number[];
  /** Todo el personal que tenga este permiso (por ejemplo `pedidos:gestionar`). */
  permiso?: Permiso;
  /** Todos los usuarios con alguno de estos roles (por ejemplo, los repartidores). */
  roles?: Rol[];
  /** Todos los usuarios de ese comercio. */
  comercioId?: number;
}

export interface NuevaNotificacion {
  distribuidoraId: number;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje?: string | null;
  /** Ruta de la aplicación a la que lleva el aviso (empieza con "/"). */
  link?: string | null;
  destino: Destino;
  /** No avisar a quien hizo la acción. */
  excluirUsuarioId?: number | undefined;
  /** Además del aviso en la app, mandar un email (solo para eventos importantes). */
  email?: boolean;
  /** Cómo se ve la notificación push cuando el tipo no alcanza (por ejemplo, un cambio de estado de pedido: confirmado, preparado…). */
  estilo?: string;
}

export interface NotificacionEmitida {
  id: number;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje: string | null;
  link: string | null;
  leida: false;
  creadoEn: Date;
}

/** Lo que usan los demás servicios para avisar; nunca lanza (un aviso que falla no debe romper una operación de negocio). */
export interface Notificador {
  notificar(notificacion: NuevaNotificacion): Promise<void>;
}

export const notificadorNulo: Notificador = {
  async notificar() {},
};

/** Roles cuyo conjunto de permisos incluye el permiso dado. */
const rolesConPermiso = (permiso: Permiso): Rol[] => ROLES.filter((rol) => permisosDe(rol).includes(permiso));

interface Opciones {
  correo: ServicioCorreo;
  push: ServicioPush;
  tiempoReal: TiempoReal;
  urlFrontend: string;
}

/**
 * Reparte cada aviso por tres vías:
 * 1. la campana de la aplicación (se guarda en la base y, si la persona está conectada, llega al instante por Socket.IO);
 * 2. notificación push al celular o la PC (si activó los avisos en ese dispositivo);
 * 3. email, solo para eventos importantes.
 * La base y el tiempo real se resuelven antes de volver; push y email salen "por detrás" para no demorar la respuesta
 * de la API si un servidor externo tarda o falla.
 */
export class ServicioNotificaciones implements Notificador {
  /** Envíos externos en curso (las pruebas esperan a que terminen con `esperarEnvios`). */
  private readonly enCurso = new Set<Promise<void>>();

  constructor(
    private readonly pool: Pool,
    private readonly opciones: Opciones,
  ) {}

  async notificar(n: NuevaNotificacion): Promise<void> {
    try {
      const destinatarios = await this.destinatarios(n);
      if (destinatarios.length === 0) return;

      const { rows } = await this.pool.query<{ id: number; usuario_id: number; creado_en: Date }>(
        `INSERT INTO notificaciones (usuario_id, tipo, titulo, mensaje, link)
         SELECT u, $2, $3, $4, $5 FROM unnest($1::int[]) AS u RETURNING id, usuario_id, creado_en`,
        [destinatarios.map((d) => d.id), n.tipo, n.titulo, n.mensaje ?? null, n.link ?? null],
      );
      const porUsuario = new Map(rows.map((r) => [r.usuario_id, r]));

      for (const d of destinatarios) {
        const fila = porUsuario.get(d.id);
        if (!fila) continue;
        const emitida: NotificacionEmitida = { id: fila.id, tipo: n.tipo, titulo: n.titulo, mensaje: n.mensaje ?? null, link: n.link ?? null, leida: false, creadoEn: fila.creado_en };
        this.opciones.tiempoReal.emitirAUsuario(d.id, 'notificacion', emitida);
      }
      this.enviarPorFuera(n, destinatarios);
    } catch (error) {
      logger.error({ err: error, tipo: n.tipo }, 'No se pudo registrar la notificación');
    }
  }

  /** Espera a que terminen los envíos de push y email en curso (para pruebas y para cerrar el servidor sin cortarlos). */
  async esperarEnvios(): Promise<void> {
    await Promise.allSettled([...this.enCurso]);
  }

  private async destinatarios(n: NuevaNotificacion): Promise<{ id: number; email: string; nombre: string }[]> {
    const { usuarioIds = [], permiso, comercioId } = n.destino;
    const roles = [...(permiso ? rolesConPermiso(permiso) : []), ...(n.destino.roles ?? [])];
    if (usuarioIds.length === 0 && roles.length === 0 && comercioId === undefined) return [];
    const { rows } = await this.pool.query<{ id: number; email: string; nombre: string }>(
      `SELECT id, email, nombre FROM usuarios
       WHERE distribuidora_id = $1 AND activo AND ($5::int IS NULL OR id <> $5)
         AND (id = ANY($2::int[]) OR rol = ANY($3::text[]) OR ($4::int IS NOT NULL AND rol = 'comercio' AND comercio_id = $4))`,
      [n.distribuidoraId, usuarioIds, roles, comercioId ?? null, n.excluirUsuarioId ?? null],
    );
    return rows;
  }

  private enviarPorFuera(n: NuevaNotificacion, destinatarios: { id: number; email: string; nombre: string }[]): void {
    const tarea = (async () => {
      await Promise.allSettled([this.enviarPush(n, destinatarios.map((d) => d.id)), n.email ? this.enviarEmails(n, destinatarios) : Promise.resolve()]);
    })();
    this.enCurso.add(tarea);
    void tarea.finally(() => this.enCurso.delete(tarea));
  }

  private async enviarPush(n: NuevaNotificacion, usuarioIds: number[]): Promise<void> {
    const { push } = this.opciones;
    if (!push.disponible) return;
    const { rows } = await this.pool.query<{ id: number; endpoint: string; p256dh: string; auth: string }>(
      'SELECT id, endpoint, p256dh, auth FROM push_suscripciones WHERE usuario_id = ANY($1::int[])',
      [usuarioIds],
    );
    const vencidas: number[] = [];
    await Promise.allSettled(
      rows.map(async (s) => {
        try {
          const resultado = await push.enviar({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { titulo: n.titulo, mensaje: n.mensaje ?? null, link: n.link ?? null, tag: n.tipo, estilo: n.estilo ?? n.tipo });
          if (resultado === 'expirada') vencidas.push(s.id);
        } catch (error) {
          logger.warn({ err: error, suscripcionId: s.id, detalle: describirErrorPush(error) }, 'No se pudo enviar la notificación push');
        }
      }),
    );
    if (vencidas.length > 0) await this.pool.query('DELETE FROM push_suscripciones WHERE id = ANY($1::int[])', [vencidas]);
  }

  private async enviarEmails(n: NuevaNotificacion, destinatarios: { email: string; nombre: string }[]): Promise<void> {
    const enlace = n.link ? new URL(n.link, this.opciones.urlFrontend).toString() : null;
    await Promise.allSettled(
      destinatarios.map(async (d) => {
        try {
          await this.opciones.correo.enviarAviso({ email: d.email, nombre: d.nombre }, { asunto: n.titulo, titulo: n.titulo, mensaje: n.mensaje ?? null, enlace });
        } catch (error) {
          logger.warn({ err: error, email: d.email }, 'No se pudo enviar el aviso por email');
        }
      }),
    );
  }
}
