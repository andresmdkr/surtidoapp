import type { Server as ServidorHttp } from 'node:http';
import { decodeJwt } from 'jose';
import { Server } from 'socket.io';
import { logger } from '../config/logger.js';
import type { UsuarioAutenticado } from '../seguridad/tokens.js';

/** Avisos en tiempo real a cada usuario conectado (campana de la aplicación y actualización de pantallas). */
export interface TiempoReal {
  /** La app lo configura al arrancar: cómo validar el token de quien se conecta y qué orígenes se aceptan. */
  configurar(config: { verificar: (token: string) => Promise<UsuarioAutenticado>; origenes: string[] }): void;
  /** Engancha Socket.IO al servidor HTTP. */
  adjuntar(servidor: ServidorHttp): void;
  /** Envía un evento a todas las pestañas y dispositivos conectados de un usuario. */
  emitirAUsuario(usuarioId: number, evento: string, datos: unknown): void;
  /** Corta todas las conexiones de una distribuidora (cuando se la suspende o se la da de baja). */
  desconectarDistribuidora(distribuidoraId: number): void;
  cerrar(): Promise<void>;
}

export const tiempoRealNulo: TiempoReal = {
  configurar() {},
  adjuntar() {},
  emitirAUsuario() {},
  desconectarDistribuidora() {},
  async cerrar() {},
};

const sala = (usuarioId: number): string => `usuario:${usuarioId}`;
const salaDistribuidora = (id: number): string => `distribuidora:${id}`;

/**
 * Socket.IO con autenticación por token de acceso (el mismo de la API). Cada usuario entra a su sala y solo
 * recibe sus propios avisos. La conexión se corta cuando vence el token: el navegador vuelve a conectarse con
 * el token renovado, así una sesión vencida o robada no escucha para siempre.
 */
export function crearTiempoReal(): TiempoReal {
  let io: Server | null = null;
  let verificar: ((token: string) => Promise<UsuarioAutenticado>) | null = null;
  let origenes: string[] = [];

  return {
    configurar(config) {
      verificar = config.verificar;
      origenes = config.origenes;
    },

    adjuntar(servidor) {
      if (!verificar) throw new Error('Falta configurar el tiempo real antes de adjuntarlo al servidor');
      const verificarToken = verificar;
      io = new Server(servidor, {
        cors: { origin: origenes },
        // Los avisos son chicos: se limita lo que un cliente puede mandar.
        maxHttpBufferSize: 10_000,
        serveClient: false,
      });

      io.use(async (socket, siguiente) => {
        try {
          const token = (socket.handshake.auth as { token?: unknown }).token;
          if (typeof token !== 'string' || token === '') return siguiente(new Error('NO_AUTENTICADO'));
          const usuario = await verificarToken(token);
          if (usuario.debeCambiarPassword) return siguiente(new Error('DEBE_CAMBIAR_PASSWORD'));
          socket.data.usuarioId = usuario.id;
          socket.data.distribuidoraId = usuario.distribuidoraId;
          socket.data.venceEn = (decodeJwt(token).exp ?? 0) * 1000;
          siguiente();
        } catch {
          siguiente(new Error('NO_AUTENTICADO'));
        }
      });

      io.on('connection', (socket) => {
        void socket.join(sala(socket.data.usuarioId as number));
        void socket.join(salaDistribuidora(socket.data.distribuidoraId as number));
        const restante = Math.max(0, (socket.data.venceEn as number) - Date.now());
        const temporizador = setTimeout(() => socket.disconnect(true), restante);
        temporizador.unref();
        socket.on('disconnect', () => clearTimeout(temporizador));
      });
    },

    emitirAUsuario(usuarioId, evento, datos) {
      if (!io) return;
      try {
        io.to(sala(usuarioId)).emit(evento, datos);
      } catch (error) {
        logger.warn({ err: error, usuarioId }, 'No se pudo emitir el aviso en tiempo real');
      }
    },

    desconectarDistribuidora(distribuidoraId) {
      io?.in(salaDistribuidora(distribuidoraId)).disconnectSockets(true);
    },

    async cerrar() {
      if (!io) return;
      const servidor = io;
      io = null;
      await servidor.close();
    },
  };
}
