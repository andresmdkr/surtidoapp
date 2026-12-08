import { isIP } from 'node:net';
import { logger } from '../config/logger.js';
import type { Cliente, Pool } from '../db/pool.js';

export interface EventoAuditoria {
  distribuidoraId?: number | null;
  usuarioId?: number | null;
  /** Acción en formato `modulo.accion`, por ejemplo `auth.login` o `usuario.crear`. */
  accion: string;
  entidad: string;
  entidadId?: number | null;
  /** Datos de contexto. Nunca incluir contraseñas ni tokens. */
  datos?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Deja constancia de una acción sensible en la tabla `auditoria` (de solo escritura).
 * Un fallo al auditar se registra en el log pero no interrumpe la operación del usuario.
 */
export async function registrarAuditoria(db: Pool | Cliente, evento: EventoAuditoria): Promise<void> {
  try {
    await db.query(
      `INSERT INTO auditoria (distribuidora_id, usuario_id, accion, entidad, entidad_id, datos, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        evento.distribuidoraId ?? null,
        evento.usuarioId ?? null,
        evento.accion,
        evento.entidad,
        evento.entidadId ?? null,
        evento.datos ? JSON.stringify(evento.datos) : null,
        evento.ip && isIP(evento.ip) ? evento.ip : null,
      ],
    );
  } catch (error) {
    logger.error({ err: error, accion: evento.accion }, 'No se pudo registrar la auditoría');
  }
}
