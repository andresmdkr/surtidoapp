import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as conectar, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { crearApp } from '../src/app.js';
import { ServicioAvisosProgramados } from '../src/servicios/avisos-programados.js';
import { crearCorreoSmtp, armarAviso } from '../src/servicios/correo.js';
import { crearTiempoReal } from '../src/servicios/tiempo-real.js';
import nodemailer from 'nodemailer';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  del: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).delete(ruta).set(conToken(s.token)).send(cuerpo),
};
const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);

async function nuevoComercio() {
  const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, limite_credito) VALUES ($1, $2, NULL) RETURNING id', [await distribuidoraId(), `Comercio de avisos ${++n}`]);
  const email = `avisos${n}@example.com`;
  const usuarioId = await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: rows[0].id });
  return { id: rows[0].id as number, usuarioId, sesion: await iniciarSesion(e.app, email) };
}
async function nuevoProducto(stock = 50, minimo = 0): Promise<number> {
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock, stock_minimo) VALUES ($1, $2, 1000, 21, $3, $4) RETURNING id', [await distribuidoraId(), `Producto de avisos ${++n}`, stock, minimo]);
  return rows[0].id;
}
const pedir = async (s: SesionDePrueba, productoId: number, cantidad = 1): Promise<number> => (await api.post(s, '/api/pedidos', { lineas: [{ productoId, cantidad }] })).body.id;
const deUsuario = (usuarioId: number, tipo?: string) => e.eventos.filter((x) => x.usuarioId === usuarioId && (!tipo || (x.datos as { tipo: string }).tipo === tipo));

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('avisos por evento', () => {
  it('un pedido nuevo avisa a ventas, administración y depósito (menos a quien lo hizo) y no al repartidor ni a otros comercios', async () => {
    const c = await nuevoComercio();
    const otro = await nuevoComercio();
    const id = await pedir(c.sesion, await nuevoProducto());
    const filas = (await e.pool.query("SELECT u.rol, n.titulo, n.link FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_nuevo' AND n.link = $1", [`/pedidos/${id}`])).rows;
    expect(new Set(filas.map((f) => f.rol))).toEqual(new Set(['admin', 'vendedor', 'deposito']));
    expect(filas[0].titulo).toMatch(/^Pedido nuevo #\d+$/);
    expect(deUsuario(otro.usuarioId)).toHaveLength(0);
    expect(e.eventos.some((x) => x.evento === 'notificacion')).toBe(true);
  });

  it('confirmar avisa al comercio por la app, push y email; preparar y entregar solo por app y push', async () => {
    const c = await nuevoComercio();
    const id = await pedir(c.sesion, await nuevoProducto());
    await api.post(c.sesion, '/api/notificaciones/push/suscripciones', { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'clave-p256dh-1', auth: 'clave-auth-1' } });
    e.avisos.length = 0;
    e.pushes.length = 0;
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await e.notificaciones.esperarEnvios();
    expect(deUsuario(c.usuarioId, 'pedido_estado')[0]!.datos).toMatchObject({ titulo: expect.stringMatching(/^Confirmamos tu pedido #/), leida: false });
    expect(e.avisos.filter((a) => a.email === `avisos${n - 1}@example.com` || a.email.startsWith('avisos'))).toHaveLength(1);
    expect(e.avisos[0]!.aviso.enlace).toBe(`http://localhost:5173/pedidos/${id}`);
    expect(e.pushes).toHaveLength(1);
    expect(e.pushes[0]!.mensaje.link).toBe(`/pedidos/${id}`);
    expect(e.pushes[0]!.mensaje.estilo).toBe('pedido_confirmado'); // elige el ícono y la vibración de la notificación

    e.avisos.length = 0;
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    await api.post(admin, `/api/pedidos/${id}/entregar`);
    await e.notificaciones.esperarEnvios();
    expect(e.avisos).toHaveLength(0);
    expect(deUsuario(c.usuarioId, 'pedido_estado').map((x) => (x.datos as { titulo: string }).titulo)).toEqual([
      expect.stringMatching(/^Confirmamos/),
      expect.stringMatching(/está preparado$/),
      expect.stringMatching(/^Entregamos/),
    ]);
  });

  it('al preparar un pedido les llega un aviso a los repartidores (y solo a ellos), con a quién llevarlo', async () => {
    const c = await nuevoComercio();
    await e.pool.query("UPDATE comercios SET direccion = 'Mitre 450, San Juan' WHERE id = $1", [c.id]);
    const id = await pedir(c.sesion, await nuevoProducto());
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(vendedor, `/api/pedidos/${id}/preparar`);
    const filas = (await e.pool.query("SELECT u.rol, n.titulo, n.mensaje, n.link FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_para_repartir' AND n.link = $1", [`/pedidos/${id}`])).rows;
    expect(filas.map((f) => f.rol)).toEqual(['repartidor']);
    expect(filas[0].titulo).toMatch(/^Para repartir: pedido #\d+$/);
    expect(filas[0].mensaje).toContain('Mitre 450, San Juan');
    const lista = await api.get(admin, '/api/pedidos?estado=preparado');
    expect(lista.body.datos.find((p: { id: number }) => p.id === id).comercio).toMatchObject({ direccion: 'Mitre 450, San Juan' });
  });

  it('al confirmar un pedido le llega un aviso al depósito (y solo a él), y el depósito lo puede preparar', async () => {
    await insertarUsuario(e.pool, { email: 'deposito.avisos@example.com', rol: 'deposito' });
    const deposito = await iniciarSesion(e.app, 'deposito.avisos@example.com');
    const c = await nuevoComercio();
    const id = await pedir(c.sesion, await nuevoProducto());
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    const filas = (await e.pool.query("SELECT u.rol, n.titulo FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_para_preparar' AND n.link = $1", [`/pedidos/${id}`])).rows;
    expect([...new Set(filas.map((f) => f.rol))]).toEqual(['deposito']);
    expect(filas[0].titulo).toMatch(/^Para preparar: pedido #\d+$/);
    expect((await api.post(deposito, `/api/pedidos/${id}/preparar`)).status).toBe(200);
  });

  it('un pedido que pasa a revisión avisa una sola vez, aunque se vuelva a validar', async () => {
    const c = await nuevoComercio();
    const id = await pedir(c.sesion, await nuevoProducto(1), 5);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(deUsuario(c.usuarioId, 'pedido_estado')).toHaveLength(1);
  });

  it('un pedido que queda a revisar le avisa al personal que lo resuelve, una sola vez y con el motivo', async () => {
    const c = await nuevoComercio();
    const id = await pedir(c.sesion, await nuevoProducto(1), 5);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    const filas = (await e.pool.query("SELECT u.rol, n.mensaje FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_a_revisar' AND n.link = $1", [`/pedidos/${id}`])).rows;
    expect([...new Set(filas.map((f) => f.rol))].sort()).toEqual(['vendedor']);
    expect(filas).toHaveLength(1);
    expect(filas[0].mensaje).toContain('Stock insuficiente');
  });

  it('las cancelaciones avisan a la otra parte', async () => {
    const c = await nuevoComercio();
    const p = await nuevoProducto();
    const a = await pedir(c.sesion, p);
    await api.post(c.sesion, `/api/pedidos/${a}/cancelar`, { motivo: 'Me equivoqué' });
    const staff = (await e.pool.query("SELECT titulo, mensaje FROM notificaciones WHERE tipo = 'pedido_cancelado' AND link = $1", [`/pedidos/${a}`])).rows;
    expect(staff[0]).toMatchObject({ mensaje: 'Me equivoqué' });
    const b = await pedir(c.sesion, p);
    e.avisos.length = 0;
    await api.post(vendedor, `/api/pedidos/${b}/cancelar`, { motivo: 'Sin reparto' });
    await e.notificaciones.esperarEnvios();
    expect(deUsuario(c.usuarioId, 'pedido_cancelado')).toHaveLength(1);
    expect(e.avisos).toHaveLength(1); // cancelar por la distribuidora también va por email
  });

  it('stock bajo avisa solo al cruzar el mínimo, no en cada movimiento', async () => {
    const p = await nuevoProducto(10, 5);
    const adminId = admin.usuarioId;
    const antes = deUsuario(adminId, 'stock_bajo').length;
    await api.post(vendedor, '/api/stock/movimientos', { productoId: p, tipo: 'ajuste', cantidad: -2, motivo: 'Rotura' }); // el vendedor no puede
    await api.post(admin, '/api/stock/movimientos', { productoId: p, tipo: 'ajuste', cantidad: -2, motivo: 'Rotura' }); // 8, sin cruzar
    const c = await nuevoComercio();
    await e.pool.query('UPDATE comercios SET limite_credito = NULL WHERE id = $1', [c.id]);
    const id = await pedir(c.sesion, p, 4);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    await api.post(admin, `/api/pedidos/${id}/entregar`); // 8 → 4: cruza el mínimo
    expect(deUsuario(adminId, 'stock_bajo').length - antes).toBe(1);
    expect((deUsuario(adminId, 'stock_bajo').at(-1)!.datos as { titulo: string }).titulo).toContain('Stock bajo');
    expect(deUsuario(vendedor.usuarioId, 'stock_bajo')).toHaveLength(0); // no gestiona stock
  });

  it('un pago avisa al comercio y al personal de cobranzas (no a quien lo cargó); anular avisa al comercio', async () => {
    const c = await nuevoComercio();
    const res = await api.post(admin, '/api/pagos', { comercioId: c.id, monto: '1500', medio: 'efectivo', claveIdempotencia: 'pago-avisos-0001' });
    expect(deUsuario(c.usuarioId, 'pago_registrado')[0]!.datos).toMatchObject({ titulo: 'Registramos tu pago de $1.500' });
    expect(deUsuario(vendedor.usuarioId, 'pago_registrado')).toHaveLength(1);
    expect(deUsuario(admin.usuarioId, 'pago_registrado').filter((x) => (x.datos as { link: string }).link === `/cobranzas/${c.id}`)).toHaveLength(0);
    await api.post(admin, '/api/pagos', { comercioId: c.id, monto: '1500', medio: 'efectivo', claveIdempotencia: 'pago-avisos-0001' }); // reintento
    expect(deUsuario(c.usuarioId, 'pago_registrado')).toHaveLength(1);
    await api.post(admin, `/api/pagos/${res.body.pago.id}/anular`, { motivo: 'Error de carga' });
    expect(deUsuario(c.usuarioId, 'pago_anulado')).toHaveLength(1);
  });
});

describe('que un envío falle no rompe la operación', () => {
  it('con el push caído el pedido se confirma igual; una suscripción vencida se borra', async () => {
    const c = await nuevoComercio();
    await api.post(c.sesion, '/api/notificaciones/push/suscripciones', { endpoint: 'https://push.example.com/vencida', keys: { p256dh: 'clave-p256dh-2', auth: 'clave-auth-2' } });
    const id = await pedir(c.sesion, await nuevoProducto());
    e.resultadoPush.siguiente = 'error';
    expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(true);
    await e.notificaciones.esperarEnvios();
    e.resultadoPush.siguiente = 'expirada';
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    await e.notificaciones.esperarEnvios();
    e.resultadoPush.siguiente = 'ok';
    expect((await e.pool.query("SELECT 1 FROM push_suscripciones WHERE endpoint = 'https://push.example.com/vencida'")).rows).toHaveLength(0);
  });
});

describe('bandeja y dispositivos', () => {
  it('cada usuario ve, cuenta y marca solo lo suyo', async () => {
    const a = await nuevoComercio();
    const b = await nuevoComercio();
    await pedir(a.sesion, await nuevoProducto());
    const id = (await api.post(admin, '/api/pagos', { comercioId: a.id, monto: '10', medio: 'otro' })).status;
    expect(id).toBe(201);
    const lista = await api.get(a.sesion, '/api/notificaciones');
    expect(lista.body.noLeidas).toBe(1);
    expect(lista.body.datos).toHaveLength(1);
    expect((await api.get(b.sesion, '/api/notificaciones')).body.datos).toHaveLength(0);
    const nid = lista.body.datos[0].id;
    expect((await api.post(b.sesion, `/api/notificaciones/${nid}/leer`)).status).toBe(404);
    expect((await api.post(a.sesion, `/api/notificaciones/${nid}/leer`)).status).toBe(204);
    expect((await api.get(a.sesion, '/api/notificaciones/contador')).body).toEqual({ noLeidas: 0 });
    expect((await api.get(a.sesion, '/api/notificaciones?estado=no_leidas')).body.datos).toHaveLength(0);
    expect((await request(e.app).get('/api/notificaciones')).status).toBe(401);
  });

  it('marcar todas como leídas', async () => {
    const c = await nuevoComercio();
    await api.post(admin, '/api/pagos', { comercioId: c.id, monto: '10', medio: 'otro' });
    await api.post(admin, '/api/pagos', { comercioId: c.id, monto: '20', medio: 'otro' });
    expect((await api.post(c.sesion, '/api/notificaciones/leer-todas')).body).toEqual({ marcadas: 2 });
  });

  it('el aviso de prueba llega a los dispositivos de quien lo pide; sin dispositivos se explica y un dispositivo vencido se borra', async () => {
    const c = await nuevoComercio();
    expect((await api.post(c.sesion, '/api/notificaciones/push/prueba')).status).toBe(409); // todavía no activó ningún dispositivo
    await api.post(c.sesion, '/api/notificaciones/push/suscripciones', { endpoint: 'https://push.example.com/prueba-1', keys: { p256dh: 'clave-p256dh-4', auth: 'clave-auth-4' } });
    e.pushes.length = 0;
    const res = await api.post(c.sesion, '/api/notificaciones/push/prueba');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dispositivos: 1, enviados: 1, vencidos: 0, fallidos: 0, detalle: null });
    expect(e.pushes).toHaveLength(1);
    expect(e.pushes[0]!.mensaje.titulo).toBe('Aviso de prueba');
    expect((await request(e.app).post('/api/notificaciones/push/prueba')).status).toBe(401);
  });

  it('se puede probar cada tipo de aviso con un ejemplo, para ver cómo se ve en el dispositivo', async () => {
    // Los ejemplos de cada tipo son solo para el administrador; el aviso de prueba común, para cualquiera.
    const c = await nuevoComercio();
    expect((await api.post(c.sesion, '/api/notificaciones/push/prueba', { estilo: 'pedido_en_camino' })).status).toBe(403);
    await api.post(admin, '/api/notificaciones/push/suscripciones', { endpoint: 'https://push.example.com/muestras', keys: { p256dh: 'clave-p256dh-6', auth: 'clave-auth-6' } });
    e.pushes.length = 0;
    const res = await api.post(admin, '/api/notificaciones/push/prueba', { estilo: 'pedido_en_camino' });
    expect(res.status).toBe(200);
    expect(e.pushes).toHaveLength(1);
    expect(e.pushes[0]!.mensaje).toMatchObject({ estilo: 'pedido_en_camino', titulo: 'Tu pedido #1642 va en camino', link: '/pedidos' });
    expect((await api.post(admin, '/api/notificaciones/push/prueba', { estilo: 'no-existe' })).status).toBe(400);
    expect((await api.post(admin, '/api/notificaciones/push/prueba')).status).toBe(200); // sin tipo: el aviso de prueba común
    expect(e.pushes.at(-1)!.mensaje.estilo).toBe('prueba');
  });

  it('si el aviso de prueba falla, devuelve el motivo para poder diagnosticarlo; si el dispositivo venció, se borra', async () => {
    const c = await nuevoComercio();
    await api.post(c.sesion, '/api/notificaciones/push/suscripciones', { endpoint: 'https://push.example.com/prueba-falla', keys: { p256dh: 'clave-p256dh-5', auth: 'clave-auth-5' } });
    e.resultadoPush.siguiente = 'error';
    const falla = await api.post(c.sesion, '/api/notificaciones/push/prueba');
    expect(falla.status).toBe(200);
    expect(falla.body).toMatchObject({ dispositivos: 1, enviados: 0, fallidos: 1, detalle: 'servicio push caído' });
    e.resultadoPush.siguiente = 'expirada';
    const vencida = await api.post(c.sesion, '/api/notificaciones/push/prueba');
    expect(vencida.body).toMatchObject({ enviados: 0, vencidos: 1, fallidos: 0 });
    expect((await e.pool.query("SELECT 1 FROM push_suscripciones WHERE endpoint = 'https://push.example.com/prueba-falla'")).rows).toHaveLength(0);
    e.resultadoPush.siguiente = 'ok';
  });

  it('alta, reasignación y baja de dispositivos push; valida la suscripción', async () => {
    const c = await nuevoComercio();
    const otro = await nuevoComercio();
    expect((await api.get(c.sesion, '/api/notificaciones/push/configuracion')).body).toEqual({ disponible: true, clavePublica: 'clave-publica-de-prueba', motivo: null });
    const sub = { endpoint: 'https://push.example.com/dispositivo', keys: { p256dh: 'clave-p256dh-3', auth: 'clave-auth-3' } };
    expect((await api.post(c.sesion, '/api/notificaciones/push/suscripciones', sub)).status).toBe(204);
    expect((await api.post(otro.sesion, '/api/notificaciones/push/suscripciones', sub)).status).toBe(204); // el dispositivo pasa a otra persona
    const dueno = (await e.pool.query('SELECT usuario_id FROM push_suscripciones WHERE endpoint = $1', [sub.endpoint])).rows;
    expect(dueno).toEqual([{ usuario_id: otro.usuarioId }]);
    await api.del(c.sesion, '/api/notificaciones/push/suscripciones', { endpoint: sub.endpoint }); // no es suyo: no hace nada
    expect((await e.pool.query('SELECT 1 FROM push_suscripciones WHERE endpoint = $1', [sub.endpoint])).rows).toHaveLength(1);
    await api.del(otro.sesion, '/api/notificaciones/push/suscripciones', { endpoint: sub.endpoint });
    expect((await e.pool.query('SELECT 1 FROM push_suscripciones WHERE endpoint = $1', [sub.endpoint])).rows).toHaveLength(0);
    for (const malo of [{ endpoint: 'http://inseguro.com/x', keys: sub.keys }, { endpoint: 'no es url', keys: sub.keys }, { endpoint: sub.endpoint, keys: { p256dh: '<script>', auth: 'x' } }, {}]) {
      expect((await api.post(c.sesion, '/api/notificaciones/push/suscripciones', malo)).status).toBe(400);
    }
  });
});

describe('recordatorio de deuda vencida', () => {
  it('avisa una vez por semana a cada comercio y resume al personal; la limpieza borra lo viejo', async () => {
    const c = await nuevoComercio();
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, p);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    await api.post(admin, `/api/pedidos/${id}/entregar`);
    await e.pool.query('ALTER TABLE movimientos_cuenta DISABLE TRIGGER movimientos_cuenta_inmutable');
    await e.pool.query('UPDATE movimientos_cuenta SET fecha_vencimiento = CURRENT_DATE - 5 WHERE pedido_id = $1', [id]);
    await e.pool.query('ALTER TABLE movimientos_cuenta ENABLE TRIGGER movimientos_cuenta_inmutable');

    const avisos = new ServicioAvisosProgramados(e.pool, e.notificaciones);
    e.avisos.length = 0;
    expect(await avisos.avisarDeudasVencidas()).toBeGreaterThanOrEqual(1);
    await e.notificaciones.esperarEnvios();
    expect(deUsuario(c.usuarioId, 'deuda_vencida')).toHaveLength(1);
    expect(e.avisos.some((a) => a.aviso.titulo === 'Tenés una deuda vencida')).toBe(true);
    expect(deUsuario(admin.usuarioId, 'deuda_vencida').length).toBeGreaterThanOrEqual(1);
    expect(await avisos.avisarDeudasVencidas()).toBe(0); // ya se avisó esta semana

    await e.pool.query("UPDATE notificaciones SET creado_en = NOW() - INTERVAL '120 days' WHERE usuario_id = $1", [c.usuarioId]);
    expect(await avisos.purgarAntiguas()).toBeGreaterThanOrEqual(1);
    expect((await api.get(c.sesion, '/api/notificaciones')).body.datos).toHaveLength(0);
  });
});

describe('correo', () => {
  it('arma el email con el texto escapado y el enlace', async () => {
    const transporte = nodemailer.createTransport({ jsonTransport: true });
    const correo = crearCorreoSmtp(transporte, 'Marquez <avisos@marquez.test>');
    const info = (await (async () => {
      const spy = vi.spyOn(transporte, 'sendMail');
      await correo.enviarAviso({ email: 'a@b.com', nombre: 'Ana' }, { asunto: 'Asunto', titulo: '<b>Hola</b>', mensaje: 'Mensaje & más', enlace: 'https://x.test/p?a=1&b="2"' });
      return spy.mock.calls[0]![0] as { html: string; text: string; subject: string; to: string };
    })());
    expect(info.subject).toBe('Asunto');
    expect(info.to).toContain('a@b.com');
    expect(info.html).not.toContain('<b>Hola</b>');
    expect(info.html).toContain('&lt;b&gt;Hola&lt;/b&gt;');
    expect(info.html).toContain('Mensaje &amp; más');
    expect(info.html).not.toContain('b="2"');
    expect(armarAviso({ email: 'a@b.com', nombre: 'Ana' }, { asunto: 'x', titulo: 'T', mensaje: null, enlace: null }).text).toContain('Hola Ana');
  });
});

describe('tiempo real (Socket.IO)', () => {
  let servidor: Server;
  let url: string;
  const tr = crearTiempoReal();
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const app = crearApp({ pool: e.pool, corsOrigin: 'http://localhost:5173', tiempoReal: tr, limites: { api: { ventanaMs: 60_000, max: 100_000 } } });
    servidor = createServer(app);
    await new Promise<void>((ok) => servidor.listen(0, ok));
    tr.adjuntar(servidor);
    url = `http://localhost:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await tr.cerrar();
  });

  const conectarCon = (token: string | undefined): Promise<Socket> =>
    new Promise((ok, falla) => {
      const s = conectar(url, { auth: token === undefined ? {} : { token }, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => ok(s));
      s.on('connect_error', (err) => falla(err));
    });

  it('rechaza conexiones sin token o con un token inválido', async () => {
    await expect(conectarCon(undefined)).rejects.toThrow('NO_AUTENTICADO');
    await expect(conectarCon('token-falso')).rejects.toThrow('NO_AUTENTICADO');
  });

  it('cada usuario recibe al instante solo sus propios avisos', async () => {
    const c = await nuevoComercio();
    const otro = await nuevoComercio();
    const mio = await conectarCon(c.sesion.token);
    const ajeno = await conectarCon(otro.sesion.token);
    const recibidos: unknown[] = [];
    const ajenos: unknown[] = [];
    mio.on('notificacion', (x) => recibidos.push(x));
    ajeno.on('notificacion', (x) => ajenos.push(x));

    const entorno = new (await import('../src/servicios/notificaciones.js')).ServicioNotificaciones(e.pool, { correo: { enviarAviso: async () => {}, enviarRestablecimientoDePassword: async () => {} }, push: { disponible: false, clavePublica: null, enviar: async () => 'ok' }, tiempoReal: tr, urlFrontend: 'http://localhost:5173' });
    await entorno.notificar({ distribuidoraId: await distribuidoraId(), tipo: 'pago_registrado', titulo: 'Hola en vivo', destino: { usuarioIds: [c.usuarioId] } });
    await vi.waitFor(() => expect(recibidos).toHaveLength(1));
    expect(recibidos[0]).toMatchObject({ titulo: 'Hola en vivo', leida: false });
    expect(ajenos).toHaveLength(0);
  });
});
