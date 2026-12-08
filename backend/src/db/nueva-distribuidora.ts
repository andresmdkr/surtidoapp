import { esCuitValido } from '../dominio/cuit.js';
import { generarPasswordTemporal, hashearPassword } from '../seguridad/contrasenas.js';
import { registrarAuditoria } from '../servicios/auditoria.js';
import { enTransaccion, type Pool } from './pool.js';

export interface DatosDistribuidoraNueva {
  nombre: string;
  razonSocial?: string | null;
  /** Con o sin guiones; si se indica, se valida el dígito verificador. */
  cuit?: string | null;
  condicionIva?: 'responsable_inscripto' | 'monotributo' | 'exento' | null;
  domicilio?: string | null;
  puntoVenta?: number | null;
  /** Primer administrador de la distribuidora. */
  admin: { nombre: string; email: string };
}

export interface DistribuidoraCreada {
  distribuidoraId: number;
  adminId: number;
  adminEmail: string;
  /** Contraseña temporal del administrador: se muestra una sola vez y debe cambiarla al entrar. */
  passwordTemporal: string;
}

/**
 * Da de alta una distribuidora cliente del sistema junto con su primer administrador (con contraseña temporal).
 * Es el primer paso de "sumar una distribuidora": a partir de ahí, ese administrador carga sus zonas, productos,
 * comercios y usuarios desde la propia aplicación. Todo ocurre en una transacción: o se crea todo o nada.
 * Los datos de las distribuidoras ya existentes no se tocan ni son visibles para la nueva (aislamiento por `distribuidora_id`).
 */
export async function crearDistribuidora(pool: Pool, datos: DatosDistribuidoraNueva): Promise<DistribuidoraCreada> {
  const nombre = datos.nombre.trim();
  const email = datos.admin.email.trim().toLowerCase();
  if (nombre.length < 2) throw new Error('El nombre de la distribuidora es demasiado corto.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('El email del administrador no es válido.');
  if (datos.admin.nombre.trim().length < 2) throw new Error('Falta el nombre del administrador.');
  let cuit: string | null = null;
  if (datos.cuit) {
    if (!esCuitValido(datos.cuit)) throw new Error('El CUIT no es válido (revisá los 11 dígitos).');
    const d = datos.cuit.replace(/-/g, '');
    cuit = `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
  }
  if (datos.puntoVenta != null && (!Number.isInteger(datos.puntoVenta) || datos.puntoVenta < 1 || datos.puntoVenta > 99999)) {
    throw new Error('El punto de venta tiene que ser un número entre 1 y 99999.');
  }

  const passwordTemporal = generarPasswordTemporal();
  const hash = await hashearPassword(passwordTemporal);

  return enTransaccion(pool, async (c) => {
    const { rows: existe } = await c.query('SELECT 1 FROM usuarios WHERE email = $1', [email]);
    if (existe.length > 0) throw new Error(`Ya existe un usuario con el email ${email}: cada cuenta pertenece a una sola distribuidora.`);

    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO distribuidoras (nombre, razon_social, cuit, condicion_iva, domicilio, punto_venta)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [nombre, datos.razonSocial ?? null, cuit, datos.condicionIva ?? null, datos.domicilio ?? null, datos.puntoVenta ?? null],
    );
    const distribuidoraId = rows[0]!.id;
    const { rows: admin } = await c.query<{ id: number }>(
      `INSERT INTO usuarios (distribuidora_id, nombre, email, password_hash, rol, debe_cambiar_password)
       VALUES ($1, $2, $3, $4, 'admin', TRUE) RETURNING id`,
      [distribuidoraId, datos.admin.nombre.trim(), email, hash],
    );
    await registrarAuditoria(c, { distribuidoraId, usuarioId: null, accion: 'distribuidora.crear', entidad: 'distribuidora', entidadId: distribuidoraId, datos: { nombre, adminEmail: email } });
    return { distribuidoraId, adminId: admin[0]!.id, adminEmail: email, passwordTemporal };
  });
}
