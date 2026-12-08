import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

export interface LimiteConfig {
  ventanaMs: number;
  max: number;
}

export interface ConfigLimites {
  /** Intentos de login fallidos por cuenta (email + IP). */
  loginPorCuenta: LimiteConfig;
  /** Intentos de login fallidos por IP, cualquiera sea el email. */
  loginPorIp: LimiteConfig;
  /** Pedidos de recuperación de contraseña por cuenta e IP. */
  recuperacion: LimiteConfig;
  /** Intentos de cambio de contraseña por usuario. */
  cambioPassword: LimiteConfig;
  /** Tope general de la API por IP. */
  api: LimiteConfig;
}

const MIN = 60_000;

export const LIMITES_POR_DEFECTO: ConfigLimites = {
  loginPorCuenta: { ventanaMs: 15 * MIN, max: 5 },
  loginPorIp: { ventanaMs: 15 * MIN, max: 30 },
  recuperacion: { ventanaMs: 60 * MIN, max: 3 },
  cambioPassword: { ventanaMs: 15 * MIN, max: 5 },
  api: { ventanaMs: 15 * MIN, max: 1000 },
};

export interface Limitadores {
  loginPorCuenta: RequestHandler;
  loginPorIp: RequestHandler;
  recuperacion: RequestHandler;
  cambioPassword: RequestHandler;
  api: RequestHandler;
}

const ipDe = (req: Request): string => ipKeyGenerator(req.ip ?? '0.0.0.0');
const emailDe = (req: Request): string => {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
};

export function crearLimitadores(config: ConfigLimites): Limitadores {
  const crear = (
    { ventanaMs, max }: LimiteConfig,
    opciones: { clave?: (req: Request) => string; soloFallidos?: boolean } = {},
  ): RequestHandler =>
    rateLimit({
      windowMs: ventanaMs,
      limit: max,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skipSuccessfulRequests: opciones.soloFallidos ?? false,
      ...(opciones.clave ? { keyGenerator: opciones.clave } : {}),
      handler: (_req, res) => {
        res.status(429).json({
          error: { codigo: 'DEMASIADOS_INTENTOS', mensaje: 'Demasiados intentos. Esperá unos minutos y volvé a probar.' },
        });
      },
    });

  return {
    loginPorCuenta: crear(config.loginPorCuenta, { clave: (req) => `${ipDe(req)}|${emailDe(req)}`, soloFallidos: true }),
    loginPorIp: crear(config.loginPorIp, { clave: ipDe, soloFallidos: true }),
    recuperacion: crear(config.recuperacion, { clave: (req) => `${ipDe(req)}|${emailDe(req)}` }),
    cambioPassword: crear(config.cambioPassword, {
      clave: (req) => `usuario:${req.usuario?.id ?? ipDe(req)}`,
      soloFallidos: true,
    }),
    api: crear(config.api, { clave: ipDe }),
  };
}
