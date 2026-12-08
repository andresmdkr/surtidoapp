import { geocodificadorNulo, type Geocodificador } from '../src/servicios/geocodificador.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { crearApp } from '../src/app.js';
import { interpreteNulo, type InterpretePedidos } from '../src/servicios/interprete-de-pedidos.js';
import { clienteIANulo, type ClienteIA } from '../src/servicios/anthropic.js';
import { env } from '../src/config/env.js';
import { asegurarBase, urlDePrueba, vaciarBase } from '../src/db/admin.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { sembrar } from '../src/db/seed/sembrar.js';
import type { ConfigLimites } from '../src/middlewares/limitadores.js';
import { hashearPassword } from '../src/seguridad/contrasenas.js';
import type { Rol } from '../src/seguridad/permisos.js';
import type { FabricaEmisor } from '../src/modulos/facturacion/arca/fabrica.js';
import type { AvisoCorreo, ServicioCorreo } from '../src/servicios/correo.js';
import { ServicioNotificaciones } from '../src/servicios/notificaciones.js';
import type { MensajePush, ResultadoPush, ServicioPush, SuscripcionPush } from '../src/servicios/push.js';
import type { TiempoReal } from '../src/servicios/tiempo-real.js';

export const PASSWORD_DE_PRUEBA = 'Marquez2026!';

/** Deja la base de pruebas vacía (nunca toca la base de desarrollo). */
export async function prepararBaseVacia(): Promise<string> {
  const url = urlDePrueba(env.DATABASE_URL);
  await asegurarBase(url);
  await vaciarBase(url);
  return url;
}

export interface Entorno {
  pool: Pool;
  url: string;
  /** Emails de recuperación de contraseña "enviados" (para leer el enlace). */
  correos: { email: string; enlace: string }[];
  /** Avisos por email "enviados" (pedido confirmado, deuda vencida…). */
  avisos: { email: string; aviso: AvisoCorreo }[];
  /** Notificaciones push "enviadas". */
  pushes: { endpoint: string; mensaje: MensajePush }[];
  /** Qué responde el próximo envío push (para simular una suscripción vencida o un error del servicio). */
  resultadoPush: { siguiente: ResultadoPush | 'error' };
  /** Distribuidoras cuyas conexiones en tiempo real se cortaron (suspensión o baja). */
  desconexiones: number[];
  /** Avisos en tiempo real emitidos. */
  eventos: { usuarioId: number; evento: string; datos: unknown }[];
  /** Repartidor de avisos de la app (para esperar a que terminen los envíos por fuera). */
  notificaciones: ServicioNotificaciones;
  /** Carpeta temporal de las imágenes subidas durante la prueba. */
  directorioSubidas: string;
  /** Crea una app nueva (con sus propios contadores de límite) sobre la misma base. */
  crearApp: (opciones?: { limites?: Partial<ConfigLimites>; ttlAccesoSegundos?: number; fabricaEmisor?: FabricaEmisor; geocodificador?: Geocodificador; claveMapas?: string | null; interprete?: InterpretePedidos; clienteIA?: ClienteIA }) => Express;
  app: Express;
  cerrar: () => Promise<void>;
}

const LIMITES_ALTOS: ConfigLimites = {
  loginPorCuenta: { ventanaMs: 60_000, max: 10_000 },
  loginPorIp: { ventanaMs: 60_000, max: 10_000 },
  recuperacion: { ventanaMs: 60_000, max: 10_000 },
  cambioPassword: { ventanaMs: 60_000, max: 10_000 },
  api: { ventanaMs: 60_000, max: 100_000 },
};

/** Base con migraciones y datos de ejemplo (poca historia, para que arranque rápido) y una app lista. */
export async function crearEntorno(): Promise<Entorno> {
  const url = await prepararBaseVacia();
  await migrar(url);
  const pool = crearPool(url);
  await sembrar(pool, { diasDeHistoria: 20 });

  const directorioSubidas = mkdtempSync(path.join(tmpdir(), 'marquez-subidas-'));
  const correos: Entorno['correos'] = [];
  const avisos: Entorno['avisos'] = [];
  const pushes: Entorno['pushes'] = [];
  const eventos: Entorno['eventos'] = [];
  const desconexiones: number[] = [];
  const correo: ServicioCorreo = {
    async enviarRestablecimientoDePassword(destino, enlace) {
      correos.push({ email: destino.email, enlace });
    },
    async enviarAviso(destino, aviso) {
      avisos.push({ email: destino.email, aviso });
    },
  };
  const resultadoPush: Entorno['resultadoPush'] = { siguiente: 'ok' };
  const push: ServicioPush = {
    disponible: true,
    clavePublica: 'clave-publica-de-prueba',
    async enviar(suscripcion: SuscripcionPush, mensaje: MensajePush) {
      if (resultadoPush.siguiente === 'error') throw new Error('servicio push caído');
      pushes.push({ endpoint: suscripcion.endpoint, mensaje });
      return resultadoPush.siguiente;
    },
  };
  const tiempoReal: TiempoReal = {
    configurar() {},
    adjuntar() {},
    emitirAUsuario(usuarioId, evento, datos) {
      eventos.push({ usuarioId, evento, datos });
    },
    desconectarDistribuidora(distribuidoraId) {
      desconexiones.push(distribuidoraId);
    },
    async cerrar() {},
  };
  const notificaciones = new ServicioNotificaciones(pool, { correo, push, tiempoReal, urlFrontend: 'http://localhost:5173' });
  const crear: Entorno['crearApp'] = (opciones = {}) =>
    crearApp({
      pool,
      corsOrigin: 'http://localhost:5173',
      directorioFrontend: null,
      correo,
      push,
      tiempoReal,
      notificaciones,
      directorioSubidas,
      limites: { ...LIMITES_ALTOS, ...opciones.limites },
      ...(opciones.ttlAccesoSegundos ? { ttlAccesoSegundos: opciones.ttlAccesoSegundos } : {}),
      ...(opciones.fabricaEmisor ? { fabricaEmisor: opciones.fabricaEmisor } : {}),
      // Las pruebas no llaman a Google ni usan las claves del .env de quien las corre.
      geocodificador: opciones.geocodificador ?? geocodificadorNulo,
      claveMapas: opciones.claveMapas ?? null,
      // Las pruebas no llaman a la API de Anthropic ni usan la clave del .env de quien las corre.
      interprete: opciones.interprete ?? interpreteNulo,
      clienteIA: opciones.clienteIA ?? clienteIANulo,
    });
  return {
    pool,
    url,
    correos,
    avisos,
    pushes,
    resultadoPush,
    eventos,
    desconexiones,
    notificaciones,
    directorioSubidas,
    crearApp: crear,
    app: crear(),
    cerrar: async () => {
      rmSync(directorioSubidas, { recursive: true, force: true });
      await pool.end();
    },
  };
}

/** Inserta un usuario directamente en la base (más rápido que pasar por la API). */
export async function insertarUsuario(
  pool: Pool,
  datos: {
    email: string;
    rol: Rol;
    distribuidoraId?: number;
    comercioId?: number | null;
    password?: string;
    activo?: boolean;
    debeCambiarPassword?: boolean;
    nombre?: string;
  },
): Promise<number> {
  const distribuidoraId =
    datos.distribuidoraId ?? Number((await pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);
  const comercioId =
    datos.rol === 'comercio'
      ? (datos.comercioId ??
        Number((await pool.query('SELECT MIN(id) AS id FROM comercios WHERE distribuidora_id = $1', [distribuidoraId])).rows[0].id))
      : null;
  const { rows } = await pool.query(
    `INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol, activo, debe_cambiar_password)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      distribuidoraId,
      comercioId,
      datos.nombre ?? 'Usuario de prueba',
      datos.email,
      await hashearPassword(datos.password ?? PASSWORD_DE_PRUEBA),
      datos.rol,
      datos.activo ?? true,
      datos.debeCambiarPassword ?? false,
    ],
  );
  return Number(rows[0].id);
}

export interface SesionDePrueba {
  token: string;
  /** Valor de la cookie del refresh token (sin el nombre). */
  refresh: string;
  /** Cabecera Cookie lista para reenviar. */
  cookie: string;
  usuarioId: number;
}

export function leerRefresh(res: request.Response): string {
  const cookies = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  const cookie = cookies.find((c) => c.startsWith('refresh_token='));
  if (!cookie) throw new Error('La respuesta no trajo la cookie refresh_token');
  return cookie.split(';')[0]!.slice('refresh_token='.length);
}

export async function iniciarSesion(
  app: Express,
  email: string,
  password: string = PASSWORD_DE_PRUEBA,
): Promise<SesionDePrueba> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login falló (${res.status}): ${JSON.stringify(res.body)}`);
  const refresh = leerRefresh(res);
  return { token: res.body.accessToken, refresh, cookie: `refresh_token=${refresh}`, usuarioId: res.body.usuario.id };
}

export const conToken = (token: string): { Authorization: string } => ({ Authorization: `Bearer ${token}` });
