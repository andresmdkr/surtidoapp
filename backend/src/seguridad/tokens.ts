import { createHash, randomBytes } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { noAutenticado } from '../errores.js';
import type { Rol } from './permisos.js';

const EMISOR = 'distribuidora-marquez';
const AUDIENCIA = 'api';

export interface UsuarioAutenticado {
  id: number;
  distribuidoraId: number;
  comercioId: number | null;
  rol: Rol;
  /** Mientras sea true, solo puede cambiar su contraseña o cerrar sesión. */
  debeCambiarPassword: boolean;
}

export interface ServicioTokens {
  /** Firma un token de acceso. `ttlSegundos` permite forzar otra duración (pruebas). */
  firmarAcceso(usuario: UsuarioAutenticado, ttlSegundos?: number): Promise<string>;
  verificarAcceso(token: string): Promise<UsuarioAutenticado>;
  ttlAccesoSegundos: number;
}

export function crearServicioTokens(secreto: string, ttlAccesoSegundos: number): ServicioTokens {
  const clave = new TextEncoder().encode(secreto);
  return {
    ttlAccesoSegundos,
    async firmarAcceso(usuario, ttlSegundos = ttlAccesoSegundos) {
      const ahora = Math.floor(Date.now() / 1000);
      return new SignJWT({
        did: usuario.distribuidoraId,
        cid: usuario.comercioId,
        rol: usuario.rol,
        dcp: usuario.debeCambiarPassword,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(String(usuario.id))
        .setIssuer(EMISOR)
        .setAudience(AUDIENCIA)
        .setIssuedAt(ahora)
        .setExpirationTime(ahora + ttlSegundos)
        .sign(clave);
    },
    async verificarAcceso(token) {
      try {
        const { payload } = await jwtVerify(token, clave, {
          issuer: EMISOR,
          audience: AUDIENCIA,
          algorithms: ['HS256'],
        });
        const id = Number(payload.sub);
        if (!Number.isInteger(id) || typeof payload.did !== 'number' || typeof payload.rol !== 'string') {
          throw noAutenticado('Token inválido');
        }
        return {
          id,
          distribuidoraId: payload.did,
          comercioId: typeof payload.cid === 'number' ? payload.cid : null,
          rol: payload.rol as Rol,
          debeCambiarPassword: payload.dcp === true,
        };
      } catch (error) {
        if (error instanceof errors.JWTExpired) throw noAutenticado('La sesión venció, volvé a iniciar sesión');
        if (error instanceof Error && error.name === 'ErrorApp') throw error;
        throw noAutenticado('Token inválido');
      }
    },
  };
}

/** Token opaco y aleatorio (refresh token, recuperación de contraseña). Se entrega una sola vez. */
export function generarTokenOpaco(): string {
  return randomBytes(48).toString('base64url');
}

/** En la base solo se guarda el hash: si se filtra la tabla, los tokens no sirven. */
export function hashearToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
