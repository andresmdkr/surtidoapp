import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Notificacion } from '../src/api/notificaciones';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_VENDEDOR, rutasConSesion, sinContenido, type LlamadaRegistrada } from './servidor-falso';
import { sockets, ultimoSocket } from './socket-falso';

const N = (extra: Partial<Notificacion> = {}): Notificacion => ({ id: 1, tipo: 'pedido_nuevo', titulo: 'Pedido nuevo #1600', mensaje: 'Kiosco Don Pepe · $92.000', link: '/pedidos/7', leida: false, creadoEn: '2026-10-05T15:05:00.000Z', ...extra });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, noLeidas = 2, lista: Notificacion[] = [N(), N({ id: 2, tipo: 'stock_bajo', titulo: 'Stock bajo: Yerba', mensaje: null, link: '/stock', leida: true })]) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas }),
    'GET /notificaciones': () => json({ datos: lista, total: lista.length, pagina: 1, limite: 10, noLeidas }),
    'GET /pedidos/7': () => json({ error: { codigo: 'X', mensaje: 'no importa' } }, 404),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], metodo: string, ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta).at(-1);

describe('campana de notificaciones', () => {
  it('muestra el contador de no leídas y lista los últimos avisos', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: 'Notificaciones, 2 sin leer' }));
    const panel = await screen.findByRole('region', { name: 'Notificaciones' });
    expect(await within(panel).findByText('Pedido nuevo #1600')).toBeInTheDocument();
    expect(within(panel).getByText('Stock bajo: Yerba')).toBeInTheDocument();
    expect(within(panel).getAllByText('Sin leer')).toHaveLength(1); // solo la primera está sin leer
  });

  it('al tocar un aviso lo marca como leído y lleva a su pantalla', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /notificaciones/1/leer': () => sinContenido() });
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: /Notificaciones/ }));
    await user.click(await screen.findByRole('button', { name: /Pedido nuevo #1600/ }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/notificaciones/1/leer')).toBeDefined());
    expect(screen.queryByRole('region', { name: 'Notificaciones' })).not.toBeInTheDocument();
    await waitFor(() => expect(ultima(llamadas, 'GET', '/pedidos/7')).toBeDefined()); // navegó al pedido
  });

  it('marca todas como leídas y se cierra con Escape', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /notificaciones/leer-todas': () => json({ marcadas: 2 }) });
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: /Notificaciones/ }));
    await user.click(await screen.findByRole('button', { name: 'Marcar todas como leídas' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/notificaciones/leer-todas')).toBeDefined());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Notificaciones' })).not.toBeInTheDocument();
  });

  it('sin avisos lo dice, y no muestra contador', async () => {
    const user = userEvent.setup();
    servidor({}, 0, []);
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: 'Notificaciones' }));
    expect(await screen.findByText('No tenés notificaciones.')).toBeInTheDocument();
  });
});

describe('tiempo real', () => {
  it('se conecta con el token de acceso y muestra el aviso que llega, refrescando la bandeja', async () => {
    const { llamadas } = servidor({ 'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 15 }) });
    renderizar('/pedidos');
    await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
    const socket = ultimoSocket()!;
    // El token se entrega en cada conexión (función `auth`).
    let auth: unknown;
    (socket.opciones as { auth: (cb: (d: unknown) => void) => void }).auth((d) => (auth = d));
    expect(auth).toEqual({ token: 'token-1' });

    const antes = llamadas.filter((l) => l.ruta === '/pedidos' && l.metodo === 'GET').length;
    act(() => socket.recibir('notificacion', N({ id: 9, titulo: 'Pedido nuevo #1700' })));
    expect(await screen.findByText('Pedido nuevo #1700')).toBeInTheDocument();
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/pedidos' && l.metodo === 'GET').length).toBeGreaterThan(antes));
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/notificaciones/contador').length).toBeGreaterThan(1));
  });

  it('si el servidor corta por token vencido, renueva la sesión y se reconecta', async () => {
    let renovaciones = 0;
    servidor({
      'POST /auth/refresh': () => {
        renovaciones += 1;
        return json({ accessToken: `token-${renovaciones}`, tipo: 'Bearer', expiraEnSegundos: 900, usuario: PERFIL_ADMIN });
      },
    });
    renderizar('/');
    await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
    const socket = ultimoSocket()!;
    const antes = renovaciones;
    act(() => socket.recibir('disconnect', 'io server disconnect'));
    await waitFor(() => expect(socket.reconexiones).toBe(1));
    expect(renovaciones).toBeGreaterThan(antes);
    act(() => socket.recibir('connect_error', new Error('NO_AUTENTICADO')));
    await waitFor(() => expect(socket.reconexiones).toBe(2));
  });

  it('cierra la conexión al salir de la aplicación', async () => {
    servidor();
    const { unmount } = renderizar('/');
    await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
    const socket = ultimoSocket()!;
    unmount();
    expect(socket.cerrado).toBe(true);
  });
});

describe('avisos push en Configuración', () => {
  it('explica cuándo el navegador no los permite', async () => {
    servidor({ 'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }) });
    renderizar('/configuracion');
    expect(await screen.findByRole('heading', { name: 'Avisos en este dispositivo' })).toBeInTheDocument();
    expect(await screen.findByText(/no permite notificaciones push/)).toBeInTheDocument(); // jsdom no tiene PushManager
  });

  /** Un navegador que sí permite push, con el permiso ya dado y este dispositivo suscripto. */
  function navegadorConPush(): { quitar: () => void } {
    const suscripcion = { endpoint: 'https://push.example.com/dispositivo', toJSON: () => ({ endpoint: 'https://push.example.com/dispositivo', keys: { p256dh: 'p256dh-de-prueba', auth: 'auth-de-prueba' } }), unsubscribe: async () => true };
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => suscripcion, subscribe: async () => suscripcion } }) } });
    return { quitar: () => void Reflect.deleteProperty(navigator, 'serviceWorker') };
  }

  it('con los avisos activados se puede mandar un aviso de prueba y se explica qué hacer si no llega', async () => {
    const dispositivo = navegadorConPush();
    try {
      const user = userEvent.setup();
      const { llamadas } = servidor({
        'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }),
        'POST /notificaciones/push/suscripciones': () => sinContenido(),
        'POST /notificaciones/push/prueba': () => json({ dispositivos: 1, enviados: 1, vencidos: 0, fallidos: 0 }),
      });
      renderizar('/configuracion');
      await user.click(await screen.findByRole('button', { name: 'Mandar un aviso de prueba' }));
      expect(await screen.findByText(/Mandamos el aviso de prueba/)).toBeInTheDocument();
      expect(screen.getByText(/ahorro de batería/)).toBeInTheDocument();
      expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/notificaciones/push/prueba')).toBe(true);
    } finally {
      dispositivo.quitar();
    }
  });

  it('«Ver cómo se ve cada aviso» es solo para el administrador; los demás solo tienen el aviso de prueba común', async () => {
    const dispositivo = navegadorConPush();
    try {
      servidor({
        ...rutasConSesion(PERFIL_VENDEDOR),
        'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }),
        'POST /notificaciones/push/suscripciones': () => sinContenido(),
      });
      renderizar('/configuracion');
      expect(await screen.findByRole('button', { name: 'Mandar un aviso de prueba' })).toBeInTheDocument();
      expect(screen.queryByText('Ver cómo se ve cada aviso')).not.toBeInTheDocument();
    } finally {
      dispositivo.quitar();
    }
  });

  it('permite mandar un ejemplo de cada tipo de aviso para ver cómo se ve', async () => {
    const dispositivo = navegadorConPush();
    try {
      const user = userEvent.setup();
      const { llamadas } = servidor({
        'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }),
        'POST /notificaciones/push/suscripciones': () => sinContenido(),
        'POST /notificaciones/push/prueba': () => json({ dispositivos: 1, enviados: 1, vencidos: 0, fallidos: 0, detalle: null }),
      });
      renderizar('/configuracion');
      await user.click(await screen.findByText('Ver cómo se ve cada aviso'));
      const comercio = screen.getByRole('group', { name: 'Para el comercio' });
      await user.click(within(comercio).getByRole('button', { name: /Va en camino/ }));
      await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/notificaciones/push/prueba').at(-1)?.cuerpo).toEqual({ estilo: 'pedido_en_camino' }));
      await user.click(within(screen.getByRole('group', { name: 'Para la distribuidora' })).getByRole('button', { name: /Stock bajo/ }));
      await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/notificaciones/push/prueba').at(-1)?.cuerpo).toEqual({ estilo: 'stock_bajo' }));
      // El botón de siempre manda el aviso de prueba común (sin tipo).
      await user.click(screen.getByRole('button', { name: 'Mandar un aviso de prueba' }));
      await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/notificaciones/push/prueba').at(-1)?.cuerpo).toEqual({}));
    } finally {
      dispositivo.quitar();
    }
  });

  it('si el aviso de prueba no se puede entregar, muestra el motivo y qué hacer (con claves distintas: reactivar el dispositivo)', async () => {
    const dispositivo = navegadorConPush();
    try {
      const user = userEvent.setup();
      servidor({
        'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }),
        'POST /notificaciones/push/suscripciones': () => sinContenido(),
        'POST /notificaciones/push/prueba': () => json({ dispositivos: 1, enviados: 0, vencidos: 0, fallidos: 1, detalle: 'Received unexpected response code (respuesta 403 del servicio de avisos del navegador): invalid JWT' }),
      });
      renderizar('/configuracion');
      await user.click(await screen.findByRole('button', { name: 'Mandar un aviso de prueba' }));
      const texto = await screen.findByText(/No se pudo entregar el aviso de prueba/);
      expect(texto).toHaveTextContent('Motivo: Received unexpected response code (respuesta 403 del servicio de avisos del navegador): invalid JWT.');
      expect(texto).toHaveTextContent('Desactivar en este dispositivo');
    } finally {
      dispositivo.quitar();
    }
  });

  it('si las claves del servidor están mal cargadas, lo explica y dice cuál es el problema', async () => {
    const dispositivo = navegadorConPush();
    try {
      servidor({ 'GET /notificaciones/push/configuracion': () => json({ disponible: false, clavePublica: null, motivo: 'La clave pública (VAPID_PUBLIC_KEY) no es válida: tiene 80 caracteres y tendría que tener 87.' }) });
      renderizar('/configuracion');
      expect(await screen.findByText(/las claves del servidor están mal cargadas/)).toHaveTextContent('tiene 80 caracteres y tendría que tener 87');
    } finally {
      dispositivo.quitar();
    }
  });

  it('al abrir la app con el permiso dado, el dispositivo se vuelve a registrar a nombre de la sesión actual', async () => {
    const dispositivo = navegadorConPush();
    try {
      const { llamadas } = servidor({
        'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }),
        'POST /notificaciones/push/suscripciones': () => sinContenido(),
      });
      renderizar('/');
      await waitFor(() => expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/notificaciones/push/suscripciones')).toBe(true));
      expect(llamadas.find((l) => l.ruta === '/notificaciones/push/suscripciones')?.cuerpo).toMatchObject({ endpoint: 'https://push.example.com/dispositivo' });
    } finally {
      dispositivo.quitar();
    }
  });

  it('si la persona desactivó los avisos en este dispositivo, no se reactivan solos al abrir la app', async () => {
    const dispositivo = navegadorConPush();
    localStorage.setItem('avisos-push-desactivados', '1');
    try {
      const { llamadas } = servidor({ 'GET /notificaciones/push/configuracion': () => json({ disponible: true, clavePublica: 'abc' }) });
      renderizar('/');
      await screen.findByRole('heading', { level: 1 });
      await new Promise((r) => setTimeout(r, 50));
      expect(llamadas.some((l) => l.ruta === '/notificaciones/push/suscripciones')).toBe(false);
    } finally {
      dispositivo.quitar();
    }
  });
});
