import type { Request, RequestHandler } from 'express';
import { noAutenticado, ErrorApp, prohibido } from '../errores.js';
import { tienePermiso, type Permiso } from '../seguridad/permisos.js';
import { MENSAJE_SIN_SERVICIO, type ControlDeServicio } from '../seguridad/servicio-activo.js';
import type { ServicioTokens, UsuarioAutenticado } from '../seguridad/tokens.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Usuario autenticado de esta petición (lo completa el middleware `autenticar`). */
    usuario?: UsuarioAutenticado;
  }
}

export interface Autenticacion {
  /** Exige un token válido y que el usuario no tenga el cambio de contraseña pendiente. */
  autenticar: RequestHandler;
  /** Igual, pero deja pasar con el cambio de contraseña pendiente (para cambiarla, ver el perfil y salir). */
  autenticarPermisivo: RequestHandler;
}

export function crearAutenticacion(tokens: ServicioTokens, control?: ControlDeServicio): Autenticacion {
  const construir =
    (permitirCambioPendiente: boolean): RequestHandler =>
    async (req, _res, next) => {
      const cabecera = req.headers.authorization;
      const coincidencia = cabecera?.match(/^Bearer\s+(\S+)$/i);
      if (!coincidencia) throw noAutenticado();

      const usuario = await tokens.verificarAcceso(coincidencia[1]!);
      // Una distribuidora suspendida o dada de baja pierde el acceso al instante, aunque su token siga vigente.
      if (control && !(await control.estaActiva(usuario.distribuidoraId))) throw new ErrorApp(403, 'DISTRIBUIDORA_SIN_SERVICIO', MENSAJE_SIN_SERVICIO);
      if (usuario.debeCambiarPassword && !permitirCambioPendiente) {
        throw new ErrorApp(403, 'DEBE_CAMBIAR_PASSWORD', 'Tenés que cambiar tu contraseña antes de continuar');
      }
      req.usuario = usuario;
      next();
    };
  return { autenticar: construir(false), autenticarPermisivo: construir(true) };
}

/** Usuario de la petición; falla si la ruta olvidó pasar por `autenticar`. */
export function usuarioDe(req: Request): UsuarioAutenticado {
  if (!req.usuario) throw noAutenticado();
  return req.usuario;
}

/** Exige que el usuario tenga todos los permisos indicados. Va siempre después de `autenticar`. */
export function requierePermiso(...permisos: Permiso[]): RequestHandler {
  return (req, _res, next) => {
    const usuario = usuarioDe(req);
    if (!permisos.every((p) => tienePermiso(usuario.rol, p))) throw prohibido();
    next();
  };
}

/** Exige que el usuario tenga al menos uno de los permisos indicados. Va siempre después de `autenticar`. */
export function requiereAlgunPermiso(...permisos: Permiso[]): RequestHandler {
  return (req, _res, next) => {
    const usuario = usuarioDe(req);
    if (!permisos.some((p) => tienePermiso(usuario.rol, p))) throw prohibido();
    next();
  };
}
