import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Geocodificador } from '../src/servicios/geocodificador.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let app: ReturnType<Entorno['crearApp']>;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let repartidor: SesionDePrueba;
let n = 0;
const FECHA = '2030-01-15';

/** Geocodificador de mentira: «Inexistente» no se encuentra; el resto cae cerca de San Juan, según el largo del texto. */
const buscadas: string[] = [];
const geocodificador: Geocodificador = {
  disponible: true,
  async buscar(direccion) {
    buscadas.push(direccion);
    if (direccion.includes('Caída')) throw new Error('Google no responde');
    if (direccion.includes('Inexistente')) return null;
    return { latitud: -31.5 - (direccion.length % 50) / 1000, longitud: -68.5 };
  },
};

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(app).post(ruta).set(conToken(s.token)).send(cuerpo),
  put: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(app).put(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};
const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras WHERE NOT es_plataforma')).rows[0].id);

async function nuevoComercio(extra: { direccion?: string | null; lat?: number; lng?: number } = {}) {
  const { rows } = await e.pool.query(
    'INSERT INTO comercios (distribuidora_id, nombre, direccion, limite_credito, latitud, longitud, ubicacion_origen) VALUES ($1, $2, $3, NULL, $4, $5, $6) RETURNING id',
    [await distribuidoraId(), `Comercio de reparto ${++n}`, extra.direccion === undefined ? `Calle ${n} 100` : extra.direccion, extra.lat ?? null, extra.lng ?? null, extra.lat === undefined ? null : 'automatica'],
  );
  const email = `reparto${n}@example.com`;
  const usuarioId = await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: rows[0].id });
  return { id: rows[0].id as number, usuarioId, sesion: await iniciarSesion(app, email) };
}
async function nuevoProducto(): Promise<number> {
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock, stock_minimo) VALUES ($1, $2, 1000, 21, 500, 0) RETURNING id', [await distribuidoraId(), `Producto de reparto ${++n}`]);
  return rows[0].id;
}
/** Un pedido preparado para la fecha de prueba. */
async function pedidoPreparado(comercio: { sesion: SesionDePrueba }, productoId: number, fecha = FECHA): Promise<number> {
  const id = (await api.post(comercio.sesion, '/api/pedidos', { lineas: [{ productoId, cantidad: 1 }] })).body.id as number;
  expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).status).toBe(200);
  expect((await api.post(admin, `/api/pedidos/${id}/preparar`)).status).toBe(200);
  await e.pool.query('UPDATE pedidos SET fecha_entrega = $2 WHERE id = $1', [id, fecha]);
  return id;
}
const avisosDe = (usuarioId: number, tipo: string) => e.eventos.filter((x) => x.usuarioId === usuarioId && (x.datos as { tipo: string }).tipo === tipo);

beforeAll(async () => {
  e = await crearEntorno();
  app = e.crearApp({ geocodificador, claveMapas: 'clave-del-navegador' });
  admin = await iniciarSesion(app, 'admin@marquez.test');
  vendedor = await iniciarSesion(app, 'vendedor@marquez.test');
  repartidor = await iniciarSesion(app, 'repartidor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('ubicación de los comercios', () => {
  it('al crear un comercio con dirección se busca su lugar en el mapa', async () => {
    const res = await api.post(admin, '/api/comercios', { nombre: 'Kiosco del mapa', direccion: 'Mitre 450, San Juan', condicionIva: 'consumidor_final' });
    expect(res.status).toBe(201);
    expect(res.body.ubicacion).toMatchObject({ origen: 'automatica' });
    expect(typeof res.body.ubicacion.latitud).toBe('number');
    expect(buscadas).toContain('Mitre 450, San Juan');
  });

  it('si Google no encuentra o falla, el comercio se crea igual, sin ubicación', async () => {
    const sinResultado = await api.post(admin, '/api/comercios', { nombre: 'Kiosco perdido', direccion: 'Calle Inexistente 1', condicionIva: 'consumidor_final' });
    expect(sinResultado.status).toBe(201);
    expect(sinResultado.body.ubicacion).toBeNull();
    const caido = await api.post(admin, '/api/comercios', { nombre: 'Kiosco con Google caído', direccion: 'Calle Caída 1', condicionIva: 'consumidor_final' });
    expect(caido.status).toBe(201);
    expect(caido.body.ubicacion).toBeNull();
  });

  it('al cambiar la dirección se vuelve a ubicar; si una persona fijó el pin a mano, no se lo pisa', async () => {
    const c = (await api.post(admin, '/api/comercios', { nombre: 'Kiosco que se muda', direccion: 'Mitre 450, San Juan', condicionIva: 'consumidor_final' })).body;
    const antes = c.ubicacion.latitud;
    const movido = await api.patch(admin, `/api/comercios/${c.id}`, { direccion: 'Una calle bastante más larga 1234, San Juan' });
    expect(movido.body.ubicacion.latitud).not.toBe(antes);

    const manual = await api.patch(admin, `/api/comercios/${c.id}`, { latitud: -31.55, longitud: -68.55 });
    expect(manual.status).toBe(200);
    expect(manual.body.ubicacion).toEqual({ latitud: -31.55, longitud: -68.55, origen: 'manual' });
    const cambioDireccion = await api.patch(admin, `/api/comercios/${c.id}`, { direccion: 'Otra dirección 1' });
    expect(cambioDireccion.body.ubicacion).toEqual({ latitud: -31.55, longitud: -68.55, origen: 'manual' });

    // El botón «ubicar por la dirección» sí la pisa, a propósito.
    const rehecho = await api.post(admin, `/api/comercios/${c.id}/ubicar`);
    expect(rehecho.status).toBe(200);
    expect(rehecho.body.ubicacion.origen).toBe('automatica');

    // Se puede quitar la ubicación.
    const quitada = await api.patch(admin, `/api/comercios/${c.id}`, { latitud: null, longitud: null });
    expect(quitada.body.ubicacion).toBeNull();
  });

  it('la latitud y la longitud van juntas y dentro de rango', async () => {
    const c = await nuevoComercio();
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { latitud: -31.5 })).status).toBe(400);
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { latitud: 123, longitud: -68 })).status).toBe(400);
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { latitud: -31.5, longitud: -68.5 })).status).toBe(200);
  });

  it('«ubicar» avisa claro si falta la dirección o no se encuentra', async () => {
    const sinDireccion = await nuevoComercio({ direccion: null });
    expect((await api.post(admin, `/api/comercios/${sinDireccion.id}/ubicar`)).body.error.codigo).toBe('SIN_DIRECCION');
    const rara = await nuevoComercio({ direccion: 'Calle Inexistente 99' });
    expect((await api.post(admin, `/api/comercios/${rara.id}/ubicar`)).body.error.codigo).toBe('DIRECCION_NO_ENCONTRADA');
    const caida = await nuevoComercio({ direccion: 'Calle Caída 99' });
    const res = await api.post(admin, `/api/comercios/${caida.id}/ubicar`);
    expect(res.status).toBe(502);
    expect(res.body.error.codigo).toBe('MAPAS_NO_DISPONIBLE');
  });

  it('sin clave de Google configurada, avisa que falta configurarla (y los comercios se crean igual)', async () => {
    const sinClave = e.crearApp();
    const c = await nuevoComercio();
    const res = await request(sinClave).post(`/api/comercios/${c.id}/ubicar`).set(conToken(admin.token));
    expect(res.status).toBe(503);
    expect(res.body.error.codigo).toBe('MAPAS_NO_CONFIGURADO');
    expect((await request(sinClave).post('/api/comercios').set(conToken(admin.token)).send({ nombre: 'Sin mapa', direccion: 'Mitre 1', condicionIva: 'consumidor_final' })).status).toBe(201);
    expect((await request(sinClave).get('/api/config/mapas').set(conToken(admin.token))).body).toEqual({ claveGoogleMaps: null });
  });

  it('«ubicar pendientes» busca los que faltan y cuenta los que no se pudieron', async () => {
    await e.pool.query('UPDATE comercios SET latitud = NULL, longitud = NULL, ubicacion_origen = NULL');
    // Un fallo de Google corta el proceso entero (suele ser de la clave o de la cuota): se prueba aparte.
    await e.pool.query("UPDATE comercios SET direccion = 'Calle normal 1' WHERE direccion LIKE '%Caída%'");
    const res = await api.post(admin, '/api/comercios/ubicar-pendientes');
    expect(res.status).toBe(200);
    expect(res.body.ubicados).toBeGreaterThan(0);
    expect(res.body.noEncontrados).toBeGreaterThan(0);
    expect(res.body).toMatchObject({ noEncontrados: expect.any(Number), sinDireccion: expect.any(Number), restantes: 0 });
    const { rows } = await e.pool.query('SELECT COUNT(*) AS n FROM comercios WHERE activo AND latitud IS NULL AND direccion IS NOT NULL AND direccion NOT LIKE \'%Inexistente%\' AND direccion NOT LIKE \'%Caída%\'');
    expect(Number(rows[0].n)).toBe(0);
  });

  it('solo el administrador ubica y edita; el vendedor y el repartidor solo ven el mapa', async () => {
    const c = await nuevoComercio({ lat: -31.5, lng: -68.5 });
    for (const s of [vendedor, repartidor]) {
      expect((await api.post(s, `/api/comercios/${c.id}/ubicar`)).status).toBe(403);
      expect((await api.post(s, '/api/comercios/ubicar-pendientes')).status).toBe(403);
      expect((await api.patch(s, `/api/comercios/${c.id}`, { latitud: -31, longitud: -68 })).status).toBe(403);
      expect((await api.get(s, '/api/comercios/mapa')).status).toBe(200);
    }
    expect((await api.get(c.sesion, '/api/comercios/mapa')).status).toBe(403);
  });
});

describe('mapa de comercios', () => {
  it('lista los comercios activos con su ubicación, zona y deuda vencida (solo para quien ve cuentas), y cuenta los que faltan ubicar', async () => {
    await e.pool.query('UPDATE comercios SET latitud = NULL, longitud = NULL, ubicacion_origen = NULL');
    const a = await nuevoComercio({ lat: -31.5, lng: -68.5 });
    await nuevoComercio();
    const inactivo = await nuevoComercio({ lat: -31.6, lng: -68.6 });
    await e.pool.query('UPDATE comercios SET activo = FALSE WHERE id = $1', [inactivo.id]);

    const mapa = (await api.get(admin, '/api/comercios/mapa')).body;
    expect(mapa.comercios.map((c: { id: number }) => c.id)).toEqual([a.id]);
    expect(mapa.comercios[0]).toMatchObject({ nombre: expect.stringContaining('Comercio de reparto'), ubicacion: { latitud: -31.5, longitud: -68.5 }, deudaVencida: false });
    expect(mapa.sinUbicacion).toBeGreaterThan(0);
    // Dice cuáles son los comercios sin ubicación (y si tienen dirección), para ir a corregirlos.
    expect(mapa.sinUbicar).toHaveLength(Math.min(100, mapa.sinUbicacion));
    expect(mapa.sinUbicar[0]).toEqual({ id: expect.any(Number), nombre: expect.any(String), conDireccion: expect.any(Boolean) });
    expect(mapa).toHaveProperty('salida');
  });
});

describe('reparto del día', () => {
  it('muestra lo que hay para llevar hasta ese día (los atrasados también) y lo entregado ese día, con la dirección y la ubicación de cada comercio', async () => {
    const fecha = '2030-06-10';
    const producto = await nuevoProducto();
    const a = await nuevoComercio({ lat: -31.51, lng: -68.51 });
    const b = await nuevoComercio();
    const atrasado = await nuevoComercio();
    const futuro = await nuevoComercio();
    const hecho = await nuevoComercio();
    const pa = await pedidoPreparado(a, producto, fecha);
    const pb = await pedidoPreparado(b, producto, fecha);
    const patrasado = await pedidoPreparado(atrasado, producto, '2030-06-08');
    const pfuturo = await pedidoPreparado(futuro, producto, '2030-06-11');
    const phecho = await pedidoPreparado(hecho, producto, fecha);
    expect((await api.post(repartidor, `/api/pedidos/${phecho}/entregar`)).status).toBe(200);

    const res = await api.get(repartidor, `/api/reparto/dia?fecha=${fecha}`);
    expect(res.status).toBe(200);
    const ids = res.body.paradas.map((p: { pedidoId: number }) => p.pedidoId);
    expect(ids).toEqual(expect.arrayContaining([pa, pb, patrasado, phecho]));
    expect(ids).not.toContain(pfuturo);
    const parada = (id: number) => res.body.paradas.find((p: { pedidoId: number }) => p.pedidoId === id);
    expect(parada(pa)).toMatchObject({ estado: 'preparado', fechaEntrega: fecha, salioAReparto: false, orden: null, comercio: { id: a.id, ubicacion: { latitud: -31.51, longitud: -68.51 } } });
    expect(parada(patrasado)).toMatchObject({ estado: 'preparado', fechaEntrega: '2030-06-08' });
    expect(parada(phecho).estado).toBe('entregado');
    expect(parada(pb).comercio.ubicacion).toBeNull();
    expect(res.body.iniciado).toBe(false);
  });

  it('solo lo ven el administrador y el repartidor', async () => {
    expect((await api.get(vendedor, `/api/reparto/dia?fecha=${FECHA}`)).status).toBe(403);
    const c = await nuevoComercio();
    expect((await api.get(c.sesion, `/api/reparto/dia?fecha=${FECHA}`)).status).toBe(403);
    expect((await api.get(admin, `/api/reparto/dia?fecha=${FECHA}`)).status).toBe(200);
    expect((await api.get(admin, '/api/reparto/dia?fecha=ayer')).status).toBe(400);
  });

  it('al iniciar el recorrido guarda el orden y avisa a cada comercio (el primero es el próximo); los que se dejan afuera no se tocan', async () => {
    const fecha = '2030-07-01';
    const producto = await nuevoProducto();
    const [a, b, c, omitido] = [await nuevoComercio(), await nuevoComercio(), await nuevoComercio(), await nuevoComercio()];
    const [pa, pb, pc, pomitido] = [await pedidoPreparado(a, producto, fecha), await pedidoPreparado(b, producto, fecha), await pedidoPreparado(c, producto, fecha), await pedidoPreparado(omitido, producto, fecha)];

    const res = await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [pb, pc, pa] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ avisados: 3 });
    expect(avisosDe(b.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(b.usuarioId, 'pedido_en_camino')).toHaveLength(0);
    expect(avisosDe(c.usuarioId, 'pedido_en_camino')).toHaveLength(1);
    expect(avisosDe(a.usuarioId, 'pedido_en_camino')).toHaveLength(1);
    expect(avisosDe(omitido.usuarioId, 'pedido_en_camino')).toHaveLength(0);
    expect(avisosDe(omitido.usuarioId, 'pedido_proximo')).toHaveLength(0);

    const dia = (await api.get(repartidor, `/api/reparto/dia?fecha=${fecha}`)).body;
    expect(dia.iniciado).toBe(true);
    const orden = (id: number) => dia.paradas.find((p: { pedidoId: number }) => p.pedidoId === id);
    expect([orden(pb).orden, orden(pc).orden, orden(pa).orden]).toEqual([1, 2, 3]);
    expect(orden(pomitido)).toMatchObject({ orden: null, salioAReparto: false });

    // Cada entrega avisa a la próxima parada, una sola vez.
    expect((await api.post(repartidor, `/api/pedidos/${pb}/entregar`)).status).toBe(200);
    expect(avisosDe(c.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(0);
    expect((await api.post(repartidor, `/api/pedidos/${pc}/entregar`)).status).toBe(200);
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect((await api.post(repartidor, `/api/pedidos/${pa}/entregar`)).status).toBe(200);
    // Entregar el que quedó afuera no avisa a nadie más (no estaba en camino).
    expect((await api.post(repartidor, `/api/pedidos/${pomitido}/entregar`)).status).toBe(200);
    expect(avisosDe(omitido.usuarioId, 'pedido_proximo')).toHaveLength(0);
    const bandeja = await api.get(c.sesion, '/api/notificaciones');
    expect(bandeja.body.datos.map((x: { titulo: string }) => x.titulo)).toEqual(expect.arrayContaining([expect.stringMatching(/^Sos la próxima entrega: pedido #\d+$/)]));
  });

  it('con un solo pedido sirve para ir directo a esa entrega', async () => {
    const producto = await nuevoProducto();
    const [a, b] = [await nuevoComercio(), await nuevoComercio()];
    const [pa] = [await pedidoPreparado(a, producto, '2030-08-01'), await pedidoPreparado(b, producto, '2030-08-01')];
    const res = await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [pa] });
    expect(res.body).toEqual({ avisados: 1 });
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(b.usuarioId, 'pedido_en_camino')).toHaveLength(0);
  });

  it('se puede retomar o sumar pedidos a un recorrido en marcha sin avisar dos veces a los que ya estaban', async () => {
    const producto = await nuevoProducto();
    const [a, b, nuevo] = [await nuevoComercio(), await nuevoComercio(), await nuevoComercio()];
    const [pa, pb] = [await pedidoPreparado(a, producto, '2030-09-01'), await pedidoPreparado(b, producto, '2030-09-01')];
    await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [pa, pb] });
    const pnuevo = await pedidoPreparado(nuevo, producto, '2030-09-01');
    const res = await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [pa, pb, pnuevo] });
    expect(res.body).toEqual({ avisados: 1 });
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(a.usuarioId, 'pedido_en_camino')).toHaveLength(0);
    expect(avisosDe(b.usuarioId, 'pedido_en_camino')).toHaveLength(1);
    expect(avisosDe(nuevo.usuarioId, 'pedido_en_camino')).toHaveLength(1);
    // Retomar sin cambios no manda nada nuevo.
    expect((await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [pa, pb, pnuevo] })).body).toEqual({ avisados: 0 });
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1);
  });

  it('si el repartidor no inició el recorrido, entregar no manda avisos de «próximo»', async () => {
    const fecha = '2030-04-01';
    const producto = await nuevoProducto();
    const [a, b] = [await nuevoComercio(), await nuevoComercio()];
    const [pa] = [await pedidoPreparado(a, producto, fecha), await pedidoPreparado(b, producto, fecha)];
    expect((await api.post(repartidor, `/api/pedidos/${pa}/entregar`)).status).toBe(200);
    expect(avisosDe(b.usuarioId, 'pedido_proximo')).toHaveLength(0);
  });

  it('rechaza pedidos que no están preparados, repetidos o de otra distribuidora, y a quien no puede repartir', async () => {
    const producto = await nuevoProducto();
    const c = await nuevoComercio();
    const pendiente = (await api.post(c.sesion, '/api/pedidos', { lineas: [{ productoId: producto, cantidad: 1 }] })).body.id as number;
    const preparado = await pedidoPreparado(c, producto, '2029-12-31');
    expect((await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [preparado, pendiente] })).status).toBe(404);
    expect((await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [preparado, preparado] })).status).toBe(400);
    expect((await api.post(repartidor, '/api/reparto/iniciar', { pedidoIds: [] })).status).toBe(400);
    expect((await api.post(vendedor, '/api/reparto/iniciar', { pedidoIds: [preparado] })).status).toBe(403);
    expect((await api.post(c.sesion, '/api/reparto/iniciar', { pedidoIds: [preparado] })).status).toBe(403);
    // Ninguno de los rechazos dejó el pedido «en camino».
    expect((await api.get(repartidor, '/api/reparto/dia?fecha=2029-12-31')).body.iniciado).toBe(false);
  });
});

describe('pausa y fin del recorrido', () => {
  let propio: SesionDePrueba;
  beforeAll(async () => {
    await insertarUsuario(e.pool, { email: 'repartidor.pausa@example.com', rol: 'repartidor' });
    propio = await iniciarSesion(app, 'repartidor.pausa@example.com');
  });

  async function recorridoEnMarcha(fecha: string, cantidad = 3) {
    const producto = await nuevoProducto();
    const comercios = [];
    const pedidos: number[] = [];
    for (let i = 0; i < cantidad; i++) {
      const c = await nuevoComercio();
      comercios.push(c);
      pedidos.push(await pedidoPreparado(c, producto, fecha));
    }
    expect((await api.post(propio, '/api/reparto/iniciar', { pedidoIds: pedidos })).status).toBe(200);
    return { comercios, pedidos };
  }

  it('en pausa, entregar no avisa a la próxima parada; al retomar, se le avisa una sola vez, y todo lo demás sigue igual', async () => {
    const { comercios, pedidos } = await recorridoEnMarcha('2032-01-10');
    const [b, c] = [comercios[1]!, comercios[2]!];
    const [pa, pb, pc] = pedidos as [number, number, number];
    expect((await api.post(propio, '/api/reparto/pausar', { pedidoIds: [pa, pb, pc] })).body).toEqual({ pausados: 3 });
    const dia = (await api.get(propio, '/api/reparto/dia?fecha=2032-01-10')).body;
    expect(dia).toMatchObject({ iniciado: true, enPausa: true });
    expect(dia.paradas.find((p: { pedidoId: number }) => p.pedidoId === pb).pausada).toBe(true);

    // Se puede seguir entregando, pero sin avisar a la próxima parada.
    expect((await api.post(propio, `/api/pedidos/${pa}/entregar`)).status).toBe(200);
    expect(avisosDe(b.usuarioId, 'pedido_proximo')).toHaveLength(0);
    // Pausar de nuevo no hace nada de más.
    expect((await api.post(propio, '/api/reparto/pausar', { pedidoIds: [pb, pc] })).body).toEqual({ pausados: 0 });

    // Al retomar, la que sigue (b) recibe «sos el próximo», una sola vez; c no recibe nada todavía.
    const retomar = await api.post(propio, '/api/reparto/iniciar', { pedidoIds: [pb, pc] });
    expect(retomar.body).toEqual({ avisados: 0 });
    expect(avisosDe(b.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(c.usuarioId, 'pedido_proximo')).toHaveLength(0);
    expect((await api.get(propio, '/api/reparto/dia?fecha=2032-01-10')).body.enPausa).toBe(false);
    // Y el flujo normal continúa: al entregar b, se avisa a c.
    expect((await api.post(propio, `/api/pedidos/${pb}/entregar`)).status).toBe(200);
    expect(avisosDe(c.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect((await api.post(propio, `/api/pedidos/${pc}/entregar`)).status).toBe(200); // se cierra el recorrido
  });

  it('terminar el recorrido devuelve los pedidos a «por repartir», avisa a sus comercios y se puede volver a empezar', async () => {
    const { comercios, pedidos } = await recorridoEnMarcha('2032-02-10');
    const [a, b, c] = [comercios[0]!, comercios[1]!, comercios[2]!];
    const [pa, pb, pc] = pedidos as [number, number, number];
    expect((await api.post(propio, `/api/pedidos/${pa}/entregar`)).status).toBe(200); // a ya se entregó
    const res = await api.post(propio, '/api/reparto/terminar', { pedidoIds: [pa, pb, pc] });
    expect(res.body).toEqual({ detenidos: 2 }); // el entregado no se toca
    expect(avisosDe(b.usuarioId, 'pedido_reparto_detenido')).toHaveLength(1);
    expect(avisosDe(c.usuarioId, 'pedido_reparto_detenido')).toHaveLength(1);
    expect(avisosDe(a.usuarioId, 'pedido_reparto_detenido')).toHaveLength(0);
    const dia = (await api.get(propio, '/api/reparto/dia?fecha=2032-02-10')).body;
    expect(dia).toMatchObject({ iniciado: false, enPausa: false });
    const preparadas = dia.paradas.filter((p: { pedidoId: number }) => p.pedidoId === pb || p.pedidoId === pc);
    expect(preparadas.map((p: { salioAReparto: boolean; orden: number | null }) => [p.salioAReparto, p.orden])).toEqual([[false, null], [false, null]]);
    // Terminarlo de nuevo no manda nada más.
    expect((await api.post(propio, '/api/reparto/terminar', { pedidoIds: [pb, pc] })).body).toEqual({ detenidos: 0 });
    expect(avisosDe(b.usuarioId, 'pedido_reparto_detenido')).toHaveLength(1);
    // Entregar uno suelto, sin recorrido, no avisa a nadie.
    const avisosDeC = avisosDe(c.usuarioId, 'pedido_proximo').length;
    expect((await api.post(propio, `/api/pedidos/${pb}/entregar`)).status).toBe(200);
    expect(avisosDe(c.usuarioId, 'pedido_proximo')).toHaveLength(avisosDeC);
    // Se puede volver a empezar: vuelven a avisarse.
    expect((await api.post(propio, '/api/reparto/iniciar', { pedidoIds: [pc] })).body).toEqual({ avisados: 1 });
    expect(avisosDe(c.usuarioId, 'pedido_proximo')).toHaveLength(avisosDeC + 1);
    expect((await api.post(propio, `/api/pedidos/${pc}/entregar`)).status).toBe(200); // se cierra el recorrido
  });

  it('durante la pausa se puede reordenar y sacar paradas; al retomar, se avisa a la que quedó primera', async () => {
    const { comercios, pedidos } = await recorridoEnMarcha('2032-04-10', 4);
    const [a, b, c, d] = comercios as [(typeof comercios)[number], (typeof comercios)[number], (typeof comercios)[number], (typeof comercios)[number]];
    const [pa, pb, pc, pd] = pedidos as [number, number, number, number];
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1); // a salió primera
    expect((await api.post(propio, '/api/reparto/pausar', { pedidoIds: pedidos })).body).toEqual({ pausados: 4 });

    // Se cambia el orden: d primero, luego c, b y a. La pausa sigue y no se avisa a nadie.
    const antes = e.eventos.length;
    expect((await api.put(propio, '/api/reparto/orden', { pedidoIds: [pd, pc, pb, pa] })).body).toEqual({ ordenados: 4 });
    expect(e.eventos).toHaveLength(antes);
    let dia = (await api.get(propio, '/api/reparto/dia?fecha=2032-04-10')).body;
    expect(dia.enPausa).toBe(true);
    const ordenDe = (id: number) => dia.paradas.find((p: { pedidoId: number }) => p.pedidoId === id).orden;
    expect([ordenDe(pd), ordenDe(pc), ordenDe(pb), ordenDe(pa)]).toEqual([1, 2, 3, 4]);

    // Se saca c del recorrido: vuelve a «por repartir», se le avisa a su comercio y el resto sigue.
    expect((await api.post(propio, '/api/reparto/quitar', { pedidoId: pc })).body).toEqual({ quitados: 1 });
    expect(avisosDe(c.usuarioId, 'pedido_reparto_detenido')).toHaveLength(1);
    dia = (await api.get(propio, '/api/reparto/dia?fecha=2032-04-10')).body;
    expect(dia.paradas.find((p: { pedidoId: number }) => p.pedidoId === pc)).toMatchObject({ salioAReparto: false, orden: null, pausada: false });
    expect(dia.enPausa).toBe(true);
    // No se puede sacar dos veces el mismo ni uno que no está en el recorrido.
    expect((await api.post(propio, '/api/reparto/quitar', { pedidoId: pc })).status).toBe(404);

    // Al retomar con el nuevo orden, d (que quedó primera) recibe «sos el próximo»; a la que ya sabía (a) no se le repite nada.
    const retomar = await api.post(propio, '/api/reparto/iniciar', { pedidoIds: [pd, pb, pa] });
    expect(retomar.body).toEqual({ avisados: 0 });
    expect(avisosDe(d.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(a.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(b.usuarioId, 'pedido_proximo')).toHaveLength(0);
    for (const id of [pd, pb, pa]) expect((await api.post(propio, `/api/pedidos/${id}/entregar`)).status).toBe(200);
    expect((await api.post(propio, `/api/pedidos/${pc}/entregar`)).status).toBe(200); // el que se sacó se entrega aparte
  });

  it('no se puede reordenar ni sacar lo que no es de tu recorrido', async () => {
    const { pedidos } = await recorridoEnMarcha('2032-05-10', 2);
    // Lo ajeno (por ejemplo, de otro repartidor) responde como inexistente.
    expect((await api.put(repartidor, '/api/reparto/orden', { pedidoIds: pedidos })).status).toBe(404);
    expect((await api.post(repartidor, '/api/reparto/quitar', { pedidoId: pedidos[0]! })).status).toBe(404);
    expect((await api.put(vendedor, '/api/reparto/orden', { pedidoIds: pedidos })).status).toBe(403);
    expect((await api.post(vendedor, '/api/reparto/quitar', { pedidoId: pedidos[0]! })).status).toBe(403);
    expect((await api.put(propio, '/api/reparto/orden', { pedidoIds: [] })).status).toBe(400);
    expect((await api.post(propio, '/api/reparto/terminar', { pedidoIds: pedidos })).body).toEqual({ detenidos: 2 });
  });

  it('el aviso a la próxima parada es del recorrido de cada repartidor: un recorrido ajeno no se mezcla', async () => {
    const otro = await iniciarSesion(app, 'admin@marquez.test'); // el administrador también puede repartir: es otro recorrido
    const producto = await nuevoProducto();
    const [x, y, z] = [await nuevoComercio(), await nuevoComercio(), await nuevoComercio()];
    const [px, py, pz] = [await pedidoPreparado(x, producto, '2032-03-10'), await pedidoPreparado(y, producto, '2032-03-10'), await pedidoPreparado(z, producto, '2032-03-10')];
    await api.post(propio, '/api/reparto/iniciar', { pedidoIds: [px, py] });
    await api.post(otro, '/api/reparto/iniciar', { pedidoIds: [pz] });
    expect(avisosDe(z.usuarioId, 'pedido_proximo')).toHaveLength(1);
    // Entregar x (del repartidor) avisa a y (de su recorrido), y no a z (de otro recorrido, que ya era su próximo).
    expect((await api.post(propio, `/api/pedidos/${px}/entregar`)).status).toBe(200);
    expect(avisosDe(y.usuarioId, 'pedido_proximo')).toHaveLength(1);
    expect(avisosDe(z.usuarioId, 'pedido_proximo')).toHaveLength(1);
  });

  it('solo quien reparte puede pausar o terminar, y hay que indicar pedidos', async () => {
    for (const ruta of ['/api/reparto/pausar', '/api/reparto/terminar']) {
      expect((await api.post(vendedor, ruta, { pedidoIds: [1] })).status).toBe(403);
      expect((await api.post(propio, ruta, { pedidoIds: [] })).status).toBe(400);
      expect((await api.post(propio, ruta, {})).status).toBe(400);
    }
  });
});

describe('punto de salida y configuración', () => {
  it('el administrador fija el depósito (a mano o por el domicilio) y el repartidor lo ve en el reparto', async () => {
    expect((await api.put(repartidor, '/api/reparto/salida', { latitud: -31.5, longitud: -68.5 })).status).toBe(403);
    expect((await api.put(admin, '/api/reparto/salida', { latitud: 123, longitud: -68.5 })).status).toBe(400);
    expect((await api.put(admin, '/api/reparto/salida', { latitud: -31.54, longitud: -68.55 })).body).toEqual({ latitud: -31.54, longitud: -68.55 });
    expect((await api.get(repartidor, `/api/reparto/dia?fecha=${FECHA}`)).body.salida).toEqual({ latitud: -31.54, longitud: -68.55 });
    expect((await api.get(vendedor, '/api/comercios/mapa')).body.salida).toEqual({ latitud: -31.54, longitud: -68.55 });

    const porDomicilio = await api.post(admin, '/api/reparto/salida/ubicar');
    expect(porDomicilio.status).toBe(200);
    expect(buscadas).toContain('Av. Ignacio de la Roza 1250 Oeste, San Juan');
  });

  it('el depósito se puede ubicar con una dirección propia (queda guardada) y se vuelve al domicilio comercial dejándola vacía', async () => {
    const propia = await api.post(admin, '/api/reparto/salida/ubicar', { direccion: 'Ruta 40 Sur km 8, Rawson' });
    expect(propia.status).toBe(200);
    expect(buscadas).toContain('Ruta 40 Sur km 8, Rawson');
    expect((await api.get(admin, '/api/comercios/mapa')).body.domicilioDeposito).toBe('Ruta 40 Sur km 8, Rawson');
    // Sin indicar nada, usa la dirección guardada del depósito.
    buscadas.length = 0;
    await api.post(admin, '/api/reparto/salida/ubicar');
    expect(buscadas).toEqual(['Ruta 40 Sur km 8, Rawson']);
    // Vacía: vuelve al domicilio comercial.
    buscadas.length = 0;
    expect((await api.post(admin, '/api/reparto/salida/ubicar', { direccion: '' })).status).toBe(200);
    expect(buscadas).toEqual(['Av. Ignacio de la Roza 1250 Oeste, San Juan']);
    expect((await api.get(admin, '/api/comercios/mapa')).body.domicilioDeposito).toBeNull();
    expect((await api.post(admin, '/api/reparto/salida/ubicar', { direccion: 'x'.repeat(201) })).status).toBe(400);
  });

  it('entrega la clave del navegador solo a quien inició sesión', async () => {
    expect((await request(app).get('/api/config/mapas')).status).toBe(401);
    expect((await api.get(repartidor, '/api/config/mapas')).body).toEqual({ claveGoogleMaps: 'clave-del-navegador' });
  });

  it('un administrador de otra distribuidora no ve ni toca los comercios ni el reparto de esta', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Distribuidora del mapa B') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.b@mapa.test', rol: 'admin', distribuidoraId: Number(rows[0].id) });
    const adminB = await iniciarSesion(app, 'admin.b@mapa.test');
    const c = await nuevoComercio({ lat: -31.5, lng: -68.5 });
    expect((await api.get(adminB, '/api/comercios/mapa')).body.comercios).toEqual([]);
    expect((await api.post(adminB, `/api/comercios/${c.id}/ubicar`)).status).toBe(404);
    expect((await api.get(adminB, `/api/reparto/dia?fecha=${FECHA}`)).body.paradas).toEqual([]);
    const producto = await nuevoProducto();
    const p = await pedidoPreparado(c, producto, '2030-05-01');
    expect((await api.post(adminB, '/api/reparto/iniciar', { pedidoIds: [p] })).status).toBe(404);
  });
});

describe('seguimiento del reparto (para quien coordina)', () => {
  const FECHA_SEGUIMIENTO = '2031-03-10';

  it('muestra quién reparte, si está en marcha o en pausa, cuántas entregas lleva y sus pedidos; y lo que nadie tomó todavía', async () => {
    await insertarUsuario(e.pool, { email: 'repartidor.primero@example.com', rol: 'repartidor', nombre: 'Ana Primera' });
    await insertarUsuario(e.pool, { email: 'repartidor.seguimiento@example.com', rol: 'repartidor', nombre: 'Zulema Segunda' });
    const primero = await iniciarSesion(app, 'repartidor.primero@example.com');
    const segundo = await iniciarSesion(app, 'repartidor.seguimiento@example.com');
    const producto = await nuevoProducto();
    const c1 = await nuevoComercio();
    const c2 = await nuevoComercio();
    const c3 = await nuevoComercio();
    const c4 = await nuevoComercio();
    const c5 = await nuevoComercio();
    const p1 = await pedidoPreparado(c1, producto, FECHA_SEGUIMIENTO);
    const p2 = await pedidoPreparado(c2, producto, FECHA_SEGUIMIENTO);
    const p3 = await pedidoPreparado(c3, producto, FECHA_SEGUIMIENTO);
    const p4 = await pedidoPreparado(c4, producto, FECHA_SEGUIMIENTO);
    const p5 = await pedidoPreparado(c5, producto, FECHA_SEGUIMIENTO); // nadie lo toma

    // Antes de salir: todos están sin tomar y no hay repartidores.
    const antes = await api.get(admin, `/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`);
    expect(antes.status).toBe(200);
    expect(antes.body.repartidores.map((x: { repartidor: { nombre: string } }) => x.repartidor.nombre)).not.toContain('Zulema Segunda');
    expect(antes.body.sinSalir.map((p: { pedidoId: number }) => p.pedidoId)).toEqual(expect.arrayContaining([p1, p2, p3, p4, p5]));

    // Uno sale con dos pedidos (y entrega el primero); el otro sale con dos y pausa.
    await api.post(primero, '/api/reparto/iniciar', { pedidoIds: [p1, p2] });
    await api.post(segundo, '/api/reparto/iniciar', { pedidoIds: [p3, p4] });
    expect((await api.post(primero, `/api/pedidos/${p1}/entregar`)).status).toBe(200);
    expect((await api.post(segundo, '/api/reparto/pausar', { pedidoIds: [p3, p4] })).status).toBe(200);

    const r = await api.get(admin, `/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`);
    expect(r.status).toBe(200);
    const diego = r.body.repartidores.find((x: { repartidor: { nombre: string } }) => x.repartidor.nombre === 'Ana Primera');
    const zulema = r.body.repartidores.find((x: { repartidor: { nombre: string } }) => x.repartidor.nombre === 'Zulema Segunda');
    expect(diego).toMatchObject({ estado: 'en_marcha', entregados: 1, total: 2, proxima: { pedidoId: p2 } });
    expect(diego.pedidos.map((p: { pedidoId: number; estado: string }) => [p.pedidoId, p.estado])).toEqual([[p1, 'entregado'], [p2, 'preparado']]);
    expect(zulema).toMatchObject({ estado: 'en_pausa', entregados: 0, total: 2, proxima: { pedidoId: p3 } });
    expect(zulema.pedidos.map((p: { pedidoId: number }) => p.pedidoId)).toEqual([p3, p4]);
    expect(r.body.sinSalir.map((p: { pedidoId: number }) => p.pedidoId)).toContain(p5);
    expect(r.body.sinSalir.map((p: { pedidoId: number }) => p.pedidoId)).not.toContain(p1);

    // Cuando entrega todo lo que llevaba, «terminó» y pasa al final de la lista.
    expect((await api.post(primero, `/api/pedidos/${p2}/entregar`)).status).toBe(200);
    const fin = await api.get(admin, `/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`);
    const diegoFin = fin.body.repartidores.find((x: { repartidor: { nombre: string } }) => x.repartidor.nombre === 'Ana Primera');
    expect(diegoFin).toMatchObject({ estado: 'termino', entregados: 2, total: 2, proxima: null });
    // La que terminó pasa después de la que sigue repartiendo (Zulema, en pausa).
    const orden = fin.body.repartidores.map((x: { repartidor: { nombre: string } }) => x.repartidor.nombre);
    expect(orden.indexOf('Ana Primera')).toBeGreaterThan(orden.indexOf('Zulema Segunda'));
  });

  it('lo ve el personal que ve todos los pedidos, pero no un comercio ni quien no inició sesión', async () => {
    const c = await nuevoComercio();
    expect((await api.get(vendedor, `/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`)).status).toBe(200);
    expect((await api.get(c.sesion, `/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`)).status).toBe(403);
    expect((await request(app).get(`/api/reparto/seguimiento?fecha=${FECHA_SEGUIMIENTO}`)).status).toBe(401);
    expect((await api.get(admin, '/api/reparto/seguimiento?fecha=ayer')).status).toBe(400);
  });
});

describe('seguimiento de un pedido (para el comercio)', () => {
  let repartidorPropio: SesionDePrueba;
  beforeAll(async () => {
    await insertarUsuario(e.pool, { email: 'repartidor.pedido@example.com', rol: 'repartidor' });
    repartidorPropio = await iniciarSesion(app, 'repartidor.pedido@example.com');
  });
  const seguimiento = (s: SesionDePrueba, id: number) => api.get(s, `/api/reparto/pedido/${id}`);

  it('cuenta las paradas que faltan antes del pedido, sin mostrar datos de los otros comercios', async () => {
    const producto = await nuevoProducto();
    const [c1, c2, c3] = [await nuevoComercio(), await nuevoComercio(), await nuevoComercio()];
    const [p1, p2, p3] = [await pedidoPreparado(c1, producto, '2033-01-10'), await pedidoPreparado(c2, producto, '2033-01-10'), await pedidoPreparado(c3, producto, '2033-01-10')];
    expect((await seguimiento(c3.sesion, p3)).body).toMatchObject({ situacion: 'sin_reparto', paradasAntes: 0 });

    await api.post(repartidorPropio, '/api/reparto/iniciar', { pedidoIds: [p1, p2, p3] });
    expect((await seguimiento(c1.sesion, p1)).body).toEqual({ situacion: 'proximo', entregadas: 0, paradasAntes: 0, motivo: null });
    expect((await seguimiento(c3.sesion, p3)).body).toEqual({ situacion: 'en_camino', entregadas: 0, paradasAntes: 2, motivo: null });

    await api.post(repartidorPropio, `/api/pedidos/${p1}/entregar`);
    expect((await seguimiento(c3.sesion, p3)).body).toEqual({ situacion: 'en_camino', entregadas: 1, paradasAntes: 1, motivo: null });
    expect((await seguimiento(c1.sesion, p1)).body.situacion).toBe('entregado');

    // En pausa, el pedido lo dice.
    await api.post(repartidorPropio, '/api/reparto/pausar', { pedidoIds: [p2, p3] });
    expect((await seguimiento(c3.sesion, p3)).body).toMatchObject({ situacion: 'en_pausa', paradasAntes: 1 });
    await api.post(repartidorPropio, `/api/pedidos/${p2}/entregar`);
    expect((await seguimiento(admin, p3)).body).toMatchObject({ situacion: 'en_pausa', paradasAntes: 0, entregadas: 2 });
    await api.post(repartidorPropio, `/api/pedidos/${p3}/entregar`);
  });

  it('si el pedido sale del recorrido sin entregarse, queda el motivo; al volver a salir, se borra', async () => {
    const producto = await nuevoProducto();
    const [c1, c2, c3] = [await nuevoComercio(), await nuevoComercio(), await nuevoComercio()];
    const [p1, p2, p3] = [await pedidoPreparado(c1, producto, '2033-01-11'), await pedidoPreparado(c2, producto, '2033-01-11'), await pedidoPreparado(c3, producto, '2033-01-11')];
    await api.post(repartidorPropio, '/api/reparto/iniciar', { pedidoIds: [p1, p2, p3] });
    await api.post(repartidorPropio, '/api/reparto/quitar', { pedidoId: p2 });
    expect((await seguimiento(c2.sesion, p2)).body).toEqual({ situacion: 'no_sale', entregadas: 0, paradasAntes: 0, motivo: 'Lo dejamos para más adelante.' });
    await api.post(repartidorPropio, '/api/reparto/terminar', { pedidoIds: [p1, p3] });
    expect((await seguimiento(c1.sesion, p1)).body).toMatchObject({ situacion: 'no_sale', motivo: 'El reparto se detuvo.' });
    await api.post(repartidorPropio, '/api/reparto/iniciar', { pedidoIds: [p1] });
    expect((await seguimiento(c1.sesion, p1)).body).toMatchObject({ situacion: 'proximo', motivo: null });
    await api.post(repartidorPropio, `/api/pedidos/${p1}/entregar`);
  });

  it('un comercio solo ve sus pedidos; el personal ve todos; sin sesión no se ve', async () => {
    const producto = await nuevoProducto();
    const [c1, c2] = [await nuevoComercio(), await nuevoComercio()];
    const p1 = await pedidoPreparado(c1, producto, '2033-01-12');
    expect((await seguimiento(c2.sesion, p1)).status).toBe(404);
    expect((await seguimiento(vendedor, p1)).status).toBe(200);
    expect((await request(app).get(`/api/reparto/pedido/${p1}`)).status).toBe(401);
    expect((await seguimiento(c1.sesion, 99999999)).status).toBe(404);
  });
});
