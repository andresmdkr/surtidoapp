import { Router, type CookieOptions, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../../config/env.js';
import { ErrorApp } from '../../errores.js';
import { usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import type { Limitadores } from '../../middlewares/limitadores.js';
import type { ContextoCliente, ServicioAuth, Sesion } from './auth.servicio.js';
import {
  esquemaCambioPassword,
  esquemaLogin,
  esquemaOlvidePassword,
  esquemaRestablecerPassword,
} from './auth.esquemas.js';

const COOKIE_REFRESH = 'refresh_token';

const contexto = (req: Request): ContextoCliente => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
});

// El refresh token viaja solo en una cookie httpOnly (el JavaScript de la página no puede leerla, lo que
// la protege de XSS) y SameSite=Strict (el navegador no la manda desde otros sitios, lo que frena CSRF).
const opcionesCookie = (expira?: Date): CookieOptions => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/auth',
  ...(expira ? { expires: expira } : {}),
});

function responderSesion(res: Response, sesion: Sesion): void {
  res.cookie(COOKIE_REFRESH, sesion.refreshToken, opcionesCookie(sesion.refreshExpiraEn));
  res.json({
    accessToken: sesion.accessToken,
    tipo: 'Bearer',
    expiraEnSegundos: sesion.expiraEnSegundos,
    usuario: sesion.usuario,
  });
}

/** Defensa extra contra CSRF: si el navegador manda `Origin`, tiene que ser uno de los permitidos. */
function verificarOrigen(origenesPermitidos: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    const origen = req.get('origin');
    if (origen && !origenesPermitidos.includes(origen)) {
      throw new ErrorApp(403, 'ORIGEN_NO_PERMITIDO', 'Origen no permitido');
    }
    next();
  };
}

export interface DependenciasRutasAuth {
  servicio: ServicioAuth;
  autenticacion: Autenticacion;
  limitadores: Limitadores;
  origenesPermitidos: readonly string[];
}

export function crearRutasAuth({ servicio, autenticacion, limitadores, origenesPermitidos }: DependenciasRutasAuth): Router {
  const router = Router();
  const origen = verificarOrigen(origenesPermitidos);

  router.post('/login', limitadores.loginPorIp, limitadores.loginPorCuenta, async (req, res) => {
    const { email, password } = esquemaLogin.parse(req.body);
    responderSesion(res, await servicio.iniciarSesion(email, password, contexto(req)));
  });

  router.post('/refresh', origen, async (req, res) => {
    const token: unknown = req.cookies?.[COOKIE_REFRESH];
    if (typeof token !== 'string' || !token) {
      throw new ErrorApp(401, 'SESION_INVALIDA', 'La sesión no es válida, iniciá sesión de nuevo');
    }
    try {
      responderSesion(res, await servicio.renovarSesion(token, contexto(req)));
    } catch (error) {
      res.clearCookie(COOKIE_REFRESH, opcionesCookie());
      throw error;
    }
  });

  router.post('/logout', origen, async (req, res) => {
    const token: unknown = req.cookies?.[COOKIE_REFRESH];
    await servicio.cerrarSesion(typeof token === 'string' ? token : undefined, contexto(req));
    res.clearCookie(COOKIE_REFRESH, opcionesCookie());
    res.status(204).end();
  });

  router.get('/me', autenticacion.autenticarPermisivo, async (req, res) => {
    res.json(await servicio.obtenerPerfil(usuarioDe(req).id));
  });

  router.post(
    '/cambiar-password',
    autenticacion.autenticarPermisivo,
    limitadores.cambioPassword,
    async (req, res) => {
      const { passwordActual, passwordNueva } = esquemaCambioPassword.parse(req.body);
      responderSesion(res, await servicio.cambiarPassword(usuarioDe(req).id, passwordActual, passwordNueva, contexto(req)));
    },
  );

  // Siempre responde 202, exista o no el email, para no revelar qué cuentas existen.
  router.post('/olvide-password', limitadores.recuperacion, async (req, res) => {
    const { email } = esquemaOlvidePassword.parse(req.body);
    await servicio.solicitarRestablecimiento(email, contexto(req));
    res.status(202).json({ mensaje: 'Si el email está registrado, te enviamos un enlace para crear una contraseña nueva.' });
  });

  router.post('/restablecer-password', async (req, res) => {
    const { token, password } = esquemaRestablecerPassword.parse(req.body);
    await servicio.restablecerPassword(token, password, contexto(req));
    res.json({ mensaje: 'Listo, ya podés iniciar sesión con tu contraseña nueva.' });
  });

  return router;
}
