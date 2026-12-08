import { enTransaccion, type Cliente, type Pool } from '../../db/pool.js';
import { conflicto, datosInvalidos, ErrorApp, noEncontrado } from '../../errores.js';
import { generarPasswordTemporal, hashearPassword } from '../../seguridad/contrasenas.js';
import type { Rol } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import type { DatosCrearUsuario, DatosEditarUsuario, FiltrosListado } from './usuarios.esquemas.js';

export interface UsuarioListado {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  comercioId: number | null;
  comercioNombre: string | null;
  /** Solo para preventistas: su comisión en porcentaje (null = sin cargar). */
  comisionPorcentaje: number | null;
  debeCambiarPassword: boolean;
  ultimoAccesoEn: Date | null;
  creadoEn: Date;
}

export interface Pagina<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}

type FilaListado = {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  comercio_id: number | null;
  comercio_nombre: string | null;
  comision_porcentaje: string | null;
  debe_cambiar_password: boolean;
  ultimo_acceso_en: Date | null;
  creado_en: Date;
  total?: string;
};

const SELECT_USUARIO = `
  SELECT u.id, u.nombre, u.email, u.rol, u.activo, u.comercio_id, c.nombre AS comercio_nombre, u.comision_porcentaje,
         u.debe_cambiar_password, u.ultimo_acceso_en, u.creado_en`;

const aUsuario = (f: FilaListado): UsuarioListado => ({
  id: f.id,
  nombre: f.nombre,
  email: f.email,
  rol: f.rol,
  activo: f.activo,
  comercioId: f.comercio_id,
  comercioNombre: f.comercio_nombre,
  comisionPorcentaje: f.comision_porcentaje === null ? null : Number(f.comision_porcentaje),
  debeCambiarPassword: f.debe_cambiar_password,
  ultimoAccesoEn: f.ultimo_acceso_en,
  creadoEn: f.creado_en,
});

/** Escapa los comodines de LIKE para que el texto buscado se tome literal. */
const escaparLike = (texto: string): string => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

const REVOCAR_SESIONES = 'UPDATE refresh_tokens SET revocado_en = NOW() WHERE usuario_id = $1 AND revocado_en IS NULL';

/** Alta, edición y baja de usuarios. Todo se limita a la distribuidora del administrador que opera. */
export class ServicioUsuarios {
  constructor(private readonly pool: Pool) {}

  async listar(actor: UsuarioAutenticado, filtros: FiltrosListado): Promise<Pagina<UsuarioListado>> {
    const condiciones = ['u.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    if (filtros.rol) agregar((m) => `u.rol = ${m}`, filtros.rol);
    if (filtros.activo !== undefined) agregar((m) => `u.activo = ${m}`, filtros.activo);
    if (filtros.comercioId) agregar((m) => `u.comercio_id = ${m}`, filtros.comercioId);
    if (filtros.buscar) {
      agregar((m) => `(u.nombre ILIKE ${m} OR u.email::text ILIKE ${m})`, `%${escaparLike(filtros.buscar)}%`);
    }
    valores.push(filtros.limite, (filtros.pagina - 1) * filtros.limite);

    const { rows } = await this.pool.query<FilaListado>(
      `${SELECT_USUARIO}, COUNT(*) OVER() AS total
       FROM usuarios u LEFT JOIN comercios c ON c.id = u.comercio_id
       WHERE ${condiciones.join(' AND ')}
       ORDER BY u.nombre, u.id
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return {
      datos: rows.map(aUsuario),
      total: rows[0]?.total ? Number(rows[0].total) : 0,
      pagina: filtros.pagina,
      limite: filtros.limite,
    };
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<UsuarioListado> {
    return aUsuario(await this.buscar(this.pool, actor.distribuidoraId, id));
  }

  /** Crea una cuenta. Si no se indica contraseña, se genera una temporal que el usuario deberá cambiar. */
  async crear(
    actor: UsuarioAutenticado,
    datos: DatosCrearUsuario,
    ip: string | null,
  ): Promise<{ usuario: UsuarioListado; passwordTemporal?: string }> {
    await this.validarComercio(this.pool, actor.distribuidoraId, datos.rol, datos.comercioId ?? null);

    const passwordTemporal = datos.password ? undefined : generarPasswordTemporal();
    const hash = await hashearPassword(datos.password ?? passwordTemporal!);
    let id: number;
    try {
      const { rows } = await this.pool.query<{ id: number }>(
        `INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol, debe_cambiar_password, comision_porcentaje)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7) RETURNING id`,
        [actor.distribuidoraId, datos.rol === 'comercio' ? datos.comercioId : null, datos.nombre, datos.email, hash, datos.rol, datos.rol === 'preventista' ? (datos.comisionPorcentaje ?? null) : null],
      );
      id = rows[0]!.id;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflicto('Ya existe un usuario con ese email', 'EMAIL_EN_USO');
      throw error;
    }
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'usuario.crear',
      entidad: 'usuario',
      entidadId: id,
      datos: { email: datos.email, rol: datos.rol, comercioId: datos.comercioId ?? null },
      ip,
    });
    const usuario = aUsuario(await this.buscar(this.pool, actor.distribuidoraId, id));
    return { usuario, ...(passwordTemporal ? { passwordTemporal } : {}) };
  }

  async editar(actor: UsuarioAutenticado, id: number, cambios: DatosEditarUsuario, ip: string | null): Promise<UsuarioListado> {
    await enTransaccion(this.pool, async (c) => {
      const actual = await this.buscar(c, actor.distribuidoraId, id, true);
      const rol = cambios.rol ?? actual.rol;
      const activo = cambios.activo ?? actual.activo;
      const comercioId = rol === 'comercio' ? (cambios.comercioId !== undefined ? cambios.comercioId : actual.comercio_id) : null;
      // La comisión es solo del preventista: si deja de serlo, se borra.
      const comision = rol === 'preventista' ? (cambios.comisionPorcentaje !== undefined ? cambios.comisionPorcentaje : actual.comision_porcentaje) : null;

      await this.validarComercio(c, actor.distribuidoraId, rol, comercioId);

      // No se permite dejar la distribuidora sin administradores ni que un admin se quite el acceso a sí mismo.
      const dejaDeSerAdminActivo = actual.rol === 'admin' && actual.activo && (rol !== 'admin' || !activo);
      if (dejaDeSerAdminActivo) {
        if (id === actor.id) {
          throw new ErrorApp(409, 'OPERACION_NO_PERMITIDA', 'No podés quitarte tu propio acceso de administrador');
        }
        await this.exigirOtroAdminActivo(c, actor.distribuidoraId, id);
      }

      await c.query(
        'UPDATE usuarios SET nombre = $2, rol = $3, comercio_id = $4, activo = $5, comision_porcentaje = $6 WHERE id = $1',
        [id, cambios.nombre ?? actual.nombre, rol, comercioId, activo, comision],
      );
      // Si cambió el rol o se dio de baja, las sesiones abiertas se cierran: tienen que volver a entrar.
      if (rol !== actual.rol || (actual.activo && !activo)) await c.query(REVOCAR_SESIONES, [id]);
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: cambios.activo === false ? 'usuario.desactivar' : 'usuario.editar',
      entidad: 'usuario',
      entidadId: id,
      datos: { ...cambios },
      ip,
    });
    return this.obtener(actor, id);
  }

  /** Genera una contraseña temporal nueva (por ejemplo, si el usuario la olvidó) y cierra sus sesiones. */
  async restablecerPassword(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<{ passwordTemporal: string }> {
    const passwordTemporal = generarPasswordTemporal();
    const hash = await hashearPassword(passwordTemporal);
    await enTransaccion(this.pool, async (c) => {
      await this.buscar(c, actor.distribuidoraId, id, true);
      await c.query('UPDATE usuarios SET password_hash = $2, debe_cambiar_password = TRUE WHERE id = $1', [id, hash]);
      await c.query(REVOCAR_SESIONES, [id]);
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'usuario.reset_password',
      entidad: 'usuario',
      entidadId: id,
      ip,
    });
    return { passwordTemporal };
  }

  private async buscar(db: Pool | Cliente, distribuidoraId: number, id: number, bloquear = false): Promise<FilaListado> {
    const { rows } = await db.query<FilaListado>(
      `${SELECT_USUARIO}
       FROM usuarios u LEFT JOIN comercios c ON c.id = u.comercio_id
       WHERE u.id = $1 AND u.distribuidora_id = $2 ${bloquear ? 'FOR UPDATE OF u' : ''}`,
      [id, distribuidoraId],
    );
    // Un usuario de otra distribuidora se trata como inexistente (no se revela que existe).
    if (!rows[0]) throw noEncontrado('El usuario');
    return rows[0];
  }

  /** Un usuario "comercio" necesita un comercio de esta distribuidora; los demás roles no pueden tenerlo. */
  private async validarComercio(db: Pool | Cliente, distribuidoraId: number, rol: Rol, comercioId: number | null): Promise<void> {
    if (rol !== 'comercio') {
      if (comercioId) throw datosInvalidos('Solo los usuarios con rol "comercio" se asocian a un comercio');
      return;
    }
    if (!comercioId) throw datosInvalidos('Un usuario con rol "comercio" necesita un comercio asociado');
    const { rowCount } = await db.query('SELECT 1 FROM comercios WHERE id = $1 AND distribuidora_id = $2', [comercioId, distribuidoraId]);
    if (!rowCount) throw datosInvalidos('El comercio indicado no existe');
  }

  private async exigirOtroAdminActivo(c: Cliente, distribuidoraId: number, excluirId: number): Promise<void> {
    const { rowCount } = await c.query(
      "SELECT 1 FROM usuarios WHERE distribuidora_id = $1 AND rol = 'admin' AND activo AND id <> $2 FOR UPDATE",
      [distribuidoraId, excluirId],
    );
    if (!rowCount) {
      throw new ErrorApp(409, 'OPERACION_NO_PERMITIDA', 'La distribuidora tiene que conservar al menos un administrador activo');
    }
  }
}
