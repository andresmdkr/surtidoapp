import { generarPasswordTemporal, hashearPassword } from '../seguridad/contrasenas.js';
import { registrarAuditoria } from '../servicios/auditoria.js';
import { enTransaccion, type Pool } from './pool.js';

export interface DatosDueno {
  nombre: string;
  email: string;
  /** Si no se indica, se genera una temporal. En ambos casos el dueño debe cambiarla al entrar. */
  password?: string;
}

export interface PlataformaAsegurada {
  plataformaId: number;
  /** `null` si ya existía un dueño (no se toca). */
  duenoCreado: { id: number; email: string; passwordTemporal: string } | null;
}

/**
 * Deja lista la «distribuidora» interna de la plataforma (sin datos de negocio) y, si todavía no hay ninguno,
 * crea el usuario dueño de SurtidoAPP. Es idempotente: se puede ejecutar en cada arranque del servidor.
 */
export async function asegurarPlataforma(pool: Pool, dueno: DatosDueno): Promise<PlataformaAsegurada> {
  const email = dueno.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('El email del dueño no es válido.');
  if (dueno.nombre.trim().length < 2) throw new Error('Falta el nombre del dueño.');
  const passwordTemporal = dueno.password ?? generarPasswordTemporal();
  const hash = await hashearPassword(passwordTemporal);

  return enTransaccion(pool, async (c) => {
    // Evita que dos arranques simultáneos creen dos plataformas.
    await c.query('SELECT pg_advisory_xact_lock(7001)');
    let { rows } = await c.query<{ id: number }>('SELECT id FROM distribuidoras WHERE es_plataforma');
    if (rows.length === 0) {
      ({ rows } = await c.query<{ id: number }>(
        "INSERT INTO distribuidoras (nombre, es_plataforma) VALUES ('SurtidoAPP', TRUE) RETURNING id",
      ));
    }
    const plataformaId = rows[0]!.id;

    const { rows: duenos } = await c.query('SELECT 1 FROM usuarios WHERE distribuidora_id = $1 LIMIT 1', [plataformaId]);
    if (duenos.length > 0) return { plataformaId, duenoCreado: null };

    const { rows: existe } = await c.query('SELECT 1 FROM usuarios WHERE email = $1', [email]);
    if (existe.length > 0) throw new Error(`Ya existe un usuario con el email ${email}.`);
    const { rows: creado } = await c.query<{ id: number }>(
      `INSERT INTO usuarios (distribuidora_id, nombre, email, password_hash, rol, debe_cambiar_password)
       VALUES ($1, $2, $3, $4, 'dueno', TRUE) RETURNING id`,
      [plataformaId, dueno.nombre.trim(), email, hash],
    );
    await registrarAuditoria(c, { distribuidoraId: plataformaId, usuarioId: null, accion: 'plataforma.crear_dueno', entidad: 'usuario', entidadId: creado[0]!.id, datos: { email } });
    return { plataformaId, duenoCreado: { id: creado[0]!.id, email, passwordTemporal } };
  });
}
