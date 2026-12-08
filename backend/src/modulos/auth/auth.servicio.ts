import { logger } from '../../config/logger.js';
import { enTransaccion, type Cliente, type Pool } from '../../db/pool.js';
import { datosInvalidos, ErrorApp, noAutenticado } from '../../errores.js';
import {
  hashearPassword,
  verificarContraFalso,
  verificarPassword,
} from '../../seguridad/contrasenas.js';
import { permisosDe, type Permiso, type Rol } from '../../seguridad/permisos.js';
import {
  generarTokenOpaco,
  hashearToken,
  type ServicioTokens,
  type UsuarioAutenticado,
} from '../../seguridad/tokens.js';
import { MENSAJE_SIN_SERVICIO } from '../../seguridad/servicio-activo.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import type { ServicioCorreo } from '../../servicios/correo.js';

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;

export interface ConfigAuth {
  refreshTtlDias: number;
  sesionMaxDias: number;
  urlFrontend: string;
}

export interface ContextoCliente {
  ip: string | null;
  userAgent: string | null;
}

export interface UsuarioPublico {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  distribuidoraId: number;
  comercioId: number | null;
  debeCambiarPassword: boolean;
}

export interface Sesion {
  accessToken: string;
  expiraEnSegundos: number;
  refreshToken: string;
  refreshExpiraEn: Date;
  usuario: UsuarioPublico;
}

export interface Perfil extends UsuarioPublico {
  distribuidora: { id: number; nombre: string };
  comercio: { id: number; nombre: string } | null;
  permisos: readonly Permiso[];
}

type FilaUsuario = {
  id: number;
  distribuidora_id: number;
  comercio_id: number | null;
  nombre: string;
  email: string;
  password_hash: string;
  rol: Rol;
  activo: boolean;
  debe_cambiar_password: boolean;
};

type FilaRefresh = {
  id: number;
  usuario_id: number;
  familia: string;
  familia_expira_en: Date;
  expira_en: Date;
  revocado_en: Date | null;
};

const COLUMNAS_USUARIO =
  'id, distribuidora_id, comercio_id, nombre, email, password_hash, rol, activo, debe_cambiar_password';

const credencialesInvalidas = (): ErrorApp =>
  new ErrorApp(401, 'CREDENCIALES_INVALIDAS', 'El email o la contraseña no son correctos');

const sinServicio = (): ErrorApp => new ErrorApp(403, 'DISTRIBUIDORA_SIN_SERVICIO', MENSAJE_SIN_SERVICIO);

const sesionInvalida = (): ErrorApp => new ErrorApp(401, 'SESION_INVALIDA', 'La sesión no es válida, iniciá sesión de nuevo');

const aPublico = (u: FilaUsuario): UsuarioPublico => ({
  id: u.id,
  nombre: u.nombre,
  email: u.email,
  rol: u.rol,
  distribuidoraId: u.distribuidora_id,
  comercioId: u.comercio_id,
  debeCambiarPassword: u.debe_cambiar_password,
});

const aAutenticado = (u: FilaUsuario): UsuarioAutenticado => ({
  id: u.id,
  distribuidoraId: u.distribuidora_id,
  comercioId: u.comercio_id,
  rol: u.rol,
  debeCambiarPassword: u.debe_cambiar_password,
});

export class ServicioAuth {
  /** ¿La distribuidora del usuario tiene el servicio activo? (no suspendida ni dada de baja) */
  private async servicioActivo(db: Pool | Cliente, distribuidoraId: number): Promise<boolean> {
    const { rows } = await db.query<{ estado: string }>('SELECT estado FROM distribuidoras WHERE id = $1', [distribuidoraId]);
    return rows[0]?.estado === 'activa';
  }

  constructor(
    private readonly pool: Pool,
    private readonly tokens: ServicioTokens,
    private readonly correo: ServicioCorreo,
    private readonly config: ConfigAuth,
  ) {}

  async iniciarSesion(email: string, password: string, ctx: ContextoCliente): Promise<Sesion> {
    const { rows } = await this.pool.query<FilaUsuario>(
      `SELECT ${COLUMNAS_USUARIO} FROM usuarios WHERE email = $1`,
      [email],
    );
    const usuario = rows[0];

    // Se verifica la contraseña aunque el email no exista (o esté inactivo): así la respuesta tarda
    // lo mismo y no se puede averiguar qué cuentas existen.
    let correcta = false;
    if (usuario) correcta = await verificarPassword(usuario.password_hash, password);
    else await verificarContraFalso(password);

    if (!usuario || !correcta || !usuario.activo) {
      await registrarAuditoria(this.pool, {
        distribuidoraId: usuario?.distribuidora_id,
        usuarioId: usuario?.id,
        accion: 'auth.login_fallido',
        entidad: 'usuario',
        entidadId: usuario?.id,
        datos: { email, motivo: !usuario ? 'email_inexistente' : !usuario.activo ? 'usuario_inactivo' : 'password_incorrecta' },
        ip: ctx.ip,
      });
      throw credencialesInvalidas();
    }

    // Con la contraseña correcta, se informa si el servicio de su distribuidora fue suspendido o dado de baja.
    if (!(await this.servicioActivo(this.pool, usuario.distribuidora_id))) {
      await registrarAuditoria(this.pool, { distribuidoraId: usuario.distribuidora_id, usuarioId: usuario.id, accion: 'auth.login_sin_servicio', entidad: 'usuario', entidadId: usuario.id, ip: ctx.ip });
      throw sinServicio();
    }

    await this.pool.query('UPDATE usuarios SET ultimo_acceso_en = NOW() WHERE id = $1', [usuario.id]);
    const sesion = await this.abrirSesion(this.pool, usuario, ctx);
    await registrarAuditoria(this.pool, {
      distribuidoraId: usuario.distribuidora_id,
      usuarioId: usuario.id,
      accion: 'auth.login',
      entidad: 'usuario',
      entidadId: usuario.id,
      ip: ctx.ip,
    });
    return sesion;
  }

  /**
   * Cambia el refresh token por uno nuevo (rotación). Si llega uno que ya fue usado, alguien lo copió:
   * se revoca toda la sesión (la "familia" de tokens) y hay que iniciar sesión de nuevo.
   */
  async renovarSesion(refreshToken: string, ctx: ContextoCliente): Promise<Sesion> {
    const hash = hashearToken(refreshToken);
    const resultado = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<FilaRefresh>(
        `SELECT id, usuario_id, familia, familia_expira_en, expira_en, revocado_en
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
        [hash],
      );
      const token = rows[0];
      if (!token) return { tipo: 'invalido' as const };

      if (token.revocado_en) {
        await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE familia = $1 AND revocado_en IS NULL', [token.familia]);
        return { tipo: 'reutilizado' as const, usuarioId: token.usuario_id };
      }
      if (token.expira_en.getTime() <= Date.now()) return { tipo: 'invalido' as const };

      const { rows: filasUsuario } = await c.query<FilaUsuario>(
        `SELECT ${COLUMNAS_USUARIO} FROM usuarios WHERE id = $1`,
        [token.usuario_id],
      );
      const usuario = filasUsuario[0];
      if (!usuario || !usuario.activo) {
        await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE familia = $1 AND revocado_en IS NULL', [token.familia]);
        return { tipo: 'invalido' as const };
      }

      if (!(await this.servicioActivo(c, usuario.distribuidora_id))) {
        await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE familia = $1 AND revocado_en IS NULL', [token.familia]);
        return { tipo: 'sin_servicio' as const };
      }

      await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE id = $1', [token.id]);
      const sesion = await this.emitirTokens(c, usuario, ctx, { familia: token.familia, familiaExpiraEn: token.familia_expira_en });
      return { tipo: 'ok' as const, sesion };
    });

    if (resultado.tipo === 'reutilizado') {
      logger.warn({ usuarioId: resultado.usuarioId }, 'Se presentó un refresh token ya usado: se revocó la sesión');
      await registrarAuditoria(this.pool, {
        usuarioId: resultado.usuarioId,
        accion: 'auth.refresh_reutilizado',
        entidad: 'usuario',
        entidadId: resultado.usuarioId,
        ip: ctx.ip,
      });
    }
    if (resultado.tipo === 'sin_servicio') throw sinServicio();
    if (resultado.tipo !== 'ok') throw sesionInvalida();
    return resultado.sesion;
  }

  /** Cierra la sesión del refresh token dado (toda su familia). Es idempotente: no falla si ya estaba cerrada. */
  async cerrarSesion(refreshToken: string | undefined, ctx: ContextoCliente): Promise<void> {
    if (!refreshToken) return;
    const { rows } = await this.pool.query<{ usuario_id: number }>(
      `UPDATE refresh_tokens SET revocado_en = NOW()
       WHERE familia = (SELECT familia FROM refresh_tokens WHERE token_hash = $1) AND revocado_en IS NULL
       RETURNING usuario_id`,
      [hashearToken(refreshToken)],
    );
    const usuarioId = rows[0]?.usuario_id;
    if (usuarioId) {
      await registrarAuditoria(this.pool, { usuarioId, accion: 'auth.logout', entidad: 'usuario', entidadId: usuarioId, ip: ctx.ip });
    }
  }

  async obtenerPerfil(usuarioId: number): Promise<Perfil> {
    const { rows } = await this.pool.query<
      FilaUsuario & { distribuidora_nombre: string; comercio_nombre: string | null }
    >(
      `SELECT u.id, u.distribuidora_id, u.comercio_id, u.nombre, u.email, u.password_hash, u.rol, u.activo,
              u.debe_cambiar_password, d.nombre AS distribuidora_nombre, c.nombre AS comercio_nombre
       FROM usuarios u
       JOIN distribuidoras d ON d.id = u.distribuidora_id
       LEFT JOIN comercios c ON c.id = u.comercio_id
       WHERE u.id = $1 AND u.activo`,
      [usuarioId],
    );
    const fila = rows[0];
    if (!fila) throw noAutenticado();
    return {
      ...aPublico(fila),
      distribuidora: { id: fila.distribuidora_id, nombre: fila.distribuidora_nombre },
      comercio: fila.comercio_id ? { id: fila.comercio_id, nombre: fila.comercio_nombre ?? '' } : null,
      permisos: permisosDe(fila.rol),
    };
  }

  /** Cambia la contraseña con la actual como prueba, cierra todas las demás sesiones y abre una nueva. */
  async cambiarPassword(usuarioId: number, actual: string, nueva: string, ctx: ContextoCliente): Promise<Sesion> {
    const { rows } = await this.pool.query<FilaUsuario>(
      `SELECT ${COLUMNAS_USUARIO} FROM usuarios WHERE id = $1 AND activo`,
      [usuarioId],
    );
    const usuario = rows[0];
    if (!usuario) throw noAutenticado();
    if (!(await verificarPassword(usuario.password_hash, actual))) {
      throw new ErrorApp(400, 'PASSWORD_ACTUAL_INCORRECTA', 'La contraseña actual no es correcta');
    }
    if (actual === nueva) throw datosInvalidos('La contraseña nueva tiene que ser distinta de la actual');

    const nuevoHash = await hashearPassword(nueva);
    const sesion = await enTransaccion(this.pool, async (c) => {
      await c.query('UPDATE usuarios SET password_hash = $2, debe_cambiar_password = FALSE WHERE id = $1', [usuarioId, nuevoHash]);
      await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE usuario_id = $1 AND revocado_en IS NULL', [usuarioId]);
      return this.abrirSesion(c, { ...usuario, debe_cambiar_password: false }, ctx);
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: usuario.distribuidora_id,
      usuarioId,
      accion: 'auth.cambio_password',
      entidad: 'usuario',
      entidadId: usuarioId,
      ip: ctx.ip,
    });
    return sesion;
  }

  /**
   * Inicia la recuperación de contraseña. Siempre termina igual (exista o no el email) para no revelar
   * qué cuentas existen; si existe, se envía por correo un enlace de un solo uso que vence en 1 hora.
   */
  async solicitarRestablecimiento(email: string, ctx: ContextoCliente): Promise<void> {
    const { rows } = await this.pool.query<FilaUsuario>(
      `SELECT ${COLUMNAS_USUARIO} FROM usuarios WHERE email = $1 AND activo`,
      [email],
    );
    const usuario = rows[0];
    if (!usuario) return;

    const token = generarTokenOpaco();
    await enTransaccion(this.pool, async (c) => {
      await c.query('UPDATE password_resets SET usado_en = NOW() WHERE usuario_id = $1 AND usado_en IS NULL', [usuario.id]);
      await c.query('INSERT INTO password_resets (usuario_id, token_hash, expira_en) VALUES ($1, $2, $3)', [
        usuario.id,
        hashearToken(token),
        new Date(Date.now() + HORA_MS),
      ]);
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: usuario.distribuidora_id,
      usuarioId: usuario.id,
      accion: 'auth.reset_solicitado',
      entidad: 'usuario',
      entidadId: usuario.id,
      ip: ctx.ip,
    });

    const enlace = `${this.config.urlFrontend}/restablecer-password?token=${encodeURIComponent(token)}`;
    try {
      await this.correo.enviarRestablecimientoDePassword({ email: usuario.email, nombre: usuario.nombre }, enlace);
    } catch (error) {
      // Un fallo del correo no debe cambiar la respuesta (revelaría que el email existe).
      logger.error({ err: error, usuarioId: usuario.id }, 'No se pudo enviar el email de recuperación');
    }
  }

  async restablecerPassword(token: string, nueva: string, ctx: ContextoCliente): Promise<void> {
    const nuevoHash = await hashearPassword(nueva);
    const usuarioId = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number; usuario_id: number }>(
        `SELECT id, usuario_id FROM password_resets
         WHERE token_hash = $1 AND usado_en IS NULL AND expira_en > NOW() FOR UPDATE`,
        [hashearToken(token)],
      );
      const reset = rows[0];
      if (!reset) throw new ErrorApp(400, 'TOKEN_INVALIDO', 'El enlace no es válido o ya venció. Pedí uno nuevo.');

      await c.query('UPDATE password_resets SET usado_en = NOW() WHERE id = $1', [reset.id]);
      const { rowCount } = await c.query(
        'UPDATE usuarios SET password_hash = $2, debe_cambiar_password = FALSE WHERE id = $1 AND activo',
        [reset.usuario_id, nuevoHash],
      );
      if (!rowCount) throw new ErrorApp(400, 'TOKEN_INVALIDO', 'El enlace no es válido o ya venció. Pedí uno nuevo.');
      await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE usuario_id = $1 AND revocado_en IS NULL', [reset.usuario_id]);
      return reset.usuario_id;
    });
    await registrarAuditoria(this.pool, {
      usuarioId,
      accion: 'auth.reset_completado',
      entidad: 'usuario',
      entidadId: usuarioId,
      ip: ctx.ip,
    });
  }

  /** Abre una sesión nueva (familia nueva de refresh tokens). */
  private abrirSesion(db: Pool | Cliente, usuario: FilaUsuario, ctx: ContextoCliente): Promise<Sesion> {
    return this.emitirTokens(db, usuario, ctx, {
      familia: null,
      familiaExpiraEn: new Date(Date.now() + this.config.sesionMaxDias * DIA_MS),
    });
  }

  private async emitirTokens(
    db: Pool | Cliente,
    usuario: FilaUsuario,
    ctx: ContextoCliente,
    familia: { familia: string | null; familiaExpiraEn: Date },
  ): Promise<Sesion> {
    const refreshToken = generarTokenOpaco();
    const expiraEn = new Date(
      Math.min(Date.now() + this.config.refreshTtlDias * DIA_MS, familia.familiaExpiraEn.getTime()),
    );
    const columnaFamilia = familia.familia ? ', familia' : '';
    const valorFamilia = familia.familia ? ', $7' : '';
    await db.query(
      `INSERT INTO refresh_tokens (usuario_id, token_hash, expira_en, familia_expira_en, user_agent, ip${columnaFamilia})
       VALUES ($1, $2, $3, $4, $5, $6${valorFamilia})`,
      [
        usuario.id,
        hashearToken(refreshToken),
        expiraEn,
        familia.familiaExpiraEn,
        ctx.userAgent?.slice(0, 300) ?? null,
        ctx.ip,
        ...(familia.familia ? [familia.familia] : []),
      ],
    );
    return {
      accessToken: await this.tokens.firmarAcceso(aAutenticado(usuario)),
      expiraEnSegundos: this.tokens.ttlAccesoSegundos,
      refreshToken,
      refreshExpiraEn: expiraEn,
      usuario: aPublico(usuario),
    };
  }
}
