import { vi } from 'vitest';
import type { Perfil } from '../src/api/auth';

type Manejador = (cuerpo: unknown, cabeceras: Headers, consulta: URLSearchParams) => Response | Promise<Response>;

export const json = (datos: unknown, estado = 200): Response =>
  new Response(JSON.stringify(datos), { status: estado, headers: { 'Content-Type': 'application/json' } });

export const errorApi = (estado: number, codigo: string, mensaje = 'error'): Response =>
  json({ error: { codigo, mensaje } }, estado);

export const sinContenido = (): Response => new Response(null, { status: 204 });

export interface LlamadaRegistrada {
  metodo: string;
  ruta: string;
  cuerpo: unknown;
  autorizacion: string | null;
  /** Parámetros de la URL (?a=1&b=2) como objeto. */
  consulta: Record<string, string>;
  tipoContenido: string | null;
}

/**
 * Reemplaza `fetch` por un servidor de mentira. Las rutas se indican como `"METODO /ruta"` (sin el
 * prefijo /api). Registra cada llamada para poder verificar cuántas y cuáles se hicieron.
 */
export function instalarServidorFalso(rutas: Record<string, Manejador>): { llamadas: LlamadaRegistrada[] } {
  const llamadas: LlamadaRegistrada[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof entrada === 'string' ? entrada : entrada.toString(), 'http://localhost');
      const ruta = url.pathname.replace(/^\/api/, '');
      const metodo = init?.method ?? 'GET';
      const cabeceras = new Headers(init?.headers);
      const cuerpo = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
      llamadas.push({
        metodo,
        ruta,
        cuerpo,
        autorizacion: cabeceras.get('Authorization'),
        consulta: Object.fromEntries(url.searchParams),
        tipoContenido: cabeceras.get('Content-Type'),
      });
      const manejador = rutas[`${metodo} ${ruta}`];
      if (!manejador) return errorApi(404, 'RUTA_NO_ENCONTRADA', `Sin manejador para ${metodo} ${ruta}`);
      return manejador(cuerpo, cabeceras, url.searchParams);
    }),
  );
  return { llamadas };
}

const PERMISOS_ADMIN: Perfil['permisos'] = [
  'usuarios:gestionar', 'comercios:ver', 'comercios:gestionar', 'zonas:gestionar', 'productos:ver',
  'productos:gestionar', 'stock:gestionar', 'pedidos:crear', 'pedidos:ver_propios', 'pedidos:ver_todos',
  'pedidos:gestionar', 'pedidos:confirmar', 'pedidos:autorizar', 'pedidos:preparar', 'pedidos:entregar', 'pagos:registrar', 'pagos:anular', 'cuenta:ver_propia', 'cuenta:ver_todas',
  'facturas:emitir', 'facturas:ver_todas', 'facturas:ver_propias', 'reportes:ver',
];

export const PERFIL_ADMIN: Perfil = {
  id: 1,
  nombre: 'Martín Rojas',
  email: 'admin@marquez.test',
  rol: 'admin',
  distribuidoraId: 1,
  comercioId: null,
  debeCambiarPassword: false,
  distribuidora: { id: 1, nombre: 'Distribuidora Marquez' },
  comercio: null,
  permisos: PERMISOS_ADMIN,
};

export const PERFIL_COMERCIO: Perfil = {
  id: 20,
  nombre: 'José Ferreyra',
  email: 'kiosco.don.pepe@example.com',
  rol: 'comercio',
  distribuidoraId: 1,
  comercioId: 5,
  debeCambiarPassword: false,
  distribuidora: { id: 1, nombre: 'Distribuidora Marquez' },
  comercio: { id: 5, nombre: 'Kiosco Don Pepe' },
  permisos: ['productos:ver', 'pedidos:crear', 'pedidos:ver_propios', 'cuenta:ver_propia', 'facturas:ver_propias'],
};

export const PERFIL_REPARTIDOR: Perfil = {
  ...PERFIL_ADMIN,
  id: 3,
  nombre: 'Diego Aguirre',
  email: 'repartidor@marquez.test',
  rol: 'repartidor',
  permisos: ['comercios:ver', 'pedidos:ver_todos', 'pedidos:entregar', 'pagos:registrar'],
};

/** Rutas típicas de un usuario con sesión válida (cookie presente): refresh y perfil. */
export function rutasConSesion(perfil: Perfil): Record<string, Manejador> {
  return {
    'POST /auth/refresh': () => json({ accessToken: 'token-1', tipo: 'Bearer', expiraEnSegundos: 900, usuario: perfil }),
    'GET /auth/me': () => json(perfil),
    'POST /auth/logout': () => sinContenido(),
  };
}

/** Rutas de un visitante sin sesión: la renovación falla. */
export const rutasSinSesion: Record<string, Manejador> = {
  'POST /auth/refresh': () => errorApi(401, 'SESION_INVALIDA'),
};

export const PERFIL_VENDEDOR: Perfil = {
  ...PERFIL_ADMIN,
  id: 2,
  nombre: 'Lucía Fernández',
  email: 'vendedor@marquez.test',
  rol: 'vendedor',
  permisos: ['comercios:ver', 'productos:ver', 'pedidos:crear', 'pedidos:ver_todos', 'pedidos:gestionar', 'pedidos:confirmar', 'pedidos:preparar', 'pagos:registrar', 'cuenta:ver_todas', 'facturas:ver_todas', 'reportes:ver'],
};

/** Administrativo: cobranzas y facturación, y autoriza excepciones de crédito de los pedidos. */
export const PERFIL_ADMINISTRATIVO: Perfil = {
  ...PERFIL_ADMIN,
  id: 5,
  nombre: 'Carolina Ibarra',
  email: 'administrativo@marquez.test',
  rol: 'administrativo',
  permisos: ['comercios:ver', 'productos:ver', 'pedidos:ver_todos', 'pedidos:confirmar', 'pedidos:autorizar', 'pagos:registrar', 'pagos:anular', 'cuenta:ver_todas', 'facturas:emitir', 'facturas:ver_todas', 'reportes:ver'],
};

/** Encargado de depósito: prepara pedidos y controla el stock; no confirma ni cancela. */
export const PERFIL_DEPOSITO: Perfil = {
  ...PERFIL_ADMIN,
  id: 4,
  nombre: 'Sergio Navarro',
  email: 'deposito@marquez.test',
  rol: 'deposito',
  permisos: ['productos:ver', 'stock:gestionar', 'pedidos:ver_todos', 'pedidos:confirmar', 'pedidos:preparar'],
};

/** El dueño de SurtidoAPP: solo administra el servicio, sin permisos sobre datos de negocio. */
export const PERFIL_DUENO: Perfil = {
  id: 90,
  nombre: 'Dueño de prueba',
  email: 'dueno@surtidoapp.test',
  rol: 'dueno',
  distribuidoraId: 99,
  comercioId: null,
  debeCambiarPassword: false,
  distribuidora: { id: 99, nombre: 'SurtidoAPP (plataforma)' },
  comercio: null,
  permisos: ['plataforma:gestionar'],
};
