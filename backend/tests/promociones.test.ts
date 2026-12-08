import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoyArgentina, sumarDias } from '../src/dominio/fechas.js';
import { conToken, crearEntorno, type Entorno, type SesionDePrueba, iniciarSesion } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let pepe: SesionDePrueba;
let n = 0;
const HOY = hoyArgentina(new Date());
const AYER = sumarDias(HOY, -1);
const MANANA = sumarDias(HOY, 1);
const EN_UNA_SEMANA = sumarDias(HOY, 7);

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
  put: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).put(ruta).set(conToken(s.token)).send(cuerpo),
  delete: (s: SesionDePrueba, ruta: string) => request(e.app).delete(ruta).set(conToken(s.token)),
};

async function nuevoProducto(precio = 1000): Promise<number> {
  const distribuidoraId = Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras WHERE NOT es_plataforma')).rows[0].id);
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, $3, 21, 500) RETURNING id', [distribuidoraId, `Producto en oferta ${++n}`, precio]);
  return rows[0].id;
}
const crearOferta = (productoId: number, precioPromocional: number | string, desde = HOY, hasta = EN_UNA_SEMANA) => api.post(admin, '/api/promociones', { productoId, precioPromocional, desde, hasta });
const catalogo = async (s: SesionDePrueba, consulta = '') => (await api.get(s, `/api/catalogo?limite=200${consulta}`)).body.datos as { id: number; precio: string; precioNormal?: string; ofertaHasta?: string }[];
const pedir = (s: SesionDePrueba, productoId: number, extra: object = {}) => api.post(s, '/api/pedidos', { lineas: [{ productoId, cantidad: 2, ...extra }] });

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
  pepe = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
});
afterAll(async () => {
  await e.cerrar();
});

describe('gestión de ofertas', () => {
  it('el administrador crea una oferta y la ve con su estado, el precio normal y el descuento', async () => {
    const id = await nuevoProducto(1000);
    const res = await crearOferta(id, 800);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ productoId: id, precioNormal: '1000.00', precioPromocional: '800.00', descuento: 20, desde: HOY, hasta: EN_UNA_SEMANA, activa: true, estado: 'vigente' });
    expect((await crearOferta(await nuevoProducto(500), 400, MANANA, EN_UNA_SEMANA)).body.estado).toBe('programada');
    const lista = (await api.get(admin, '/api/promociones')).body as { id: number }[];
    expect(lista.map((p) => p.id)).toContain(res.body.id);
  });

  it('el precio de oferta tiene que ser menor al normal; las fechas, coherentes; y el producto, existir y estar activo', async () => {
    const id = await nuevoProducto(1000);
    expect((await crearOferta(id, 1000)).status).toBe(400);
    expect((await crearOferta(id, 1200)).status).toBe(400);
    expect((await crearOferta(id, 0)).status).toBe(400);
    expect((await crearOferta(id, 900, EN_UNA_SEMANA, HOY)).status).toBe(400); // termina antes de empezar
    expect((await crearOferta(id, 900, sumarDias(HOY, -10), AYER)).status).toBe(400); // ya venció
    expect((await crearOferta(99999999, 900)).status).toBe(404);
    await e.pool.query('UPDATE productos SET activo = FALSE WHERE id = $1', [id]);
    expect((await crearOferta(id, 900)).status).toBe(400);
    expect((await api.post(admin, '/api/promociones', { productoId: id, precioPromocional: 'abc', desde: HOY, hasta: HOY })).status).toBe(400);
  });

  it('un producto no puede tener dos ofertas activas en las mismas fechas', async () => {
    const id = await nuevoProducto(1000);
    expect((await crearOferta(id, 800, HOY, EN_UNA_SEMANA)).status).toBe(201);
    const choque = await crearOferta(id, 700, MANANA, sumarDias(HOY, 20));
    expect(choque.status).toBe(409);
    expect(choque.body.error.codigo).toBe('PROMOCION_SUPERPUESTA');
    // En fechas distintas sí.
    expect((await crearOferta(id, 700, sumarDias(HOY, 8), sumarDias(HOY, 20))).status).toBe(201);
  });

  it('se puede cambiar el precio y las fechas, pausar y volver a activar; no se vuelve a activar una vencida ni con precio que no baja', async () => {
    const id = await nuevoProducto(1000);
    const oferta = (await crearOferta(id, 800)).body;
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, { precioPromocional: 750 })).body).toMatchObject({ precioPromocional: '750.00', descuento: 25 });
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, { precioPromocional: 1000 })).status).toBe(400);
    const pausada = await api.patch(admin, `/api/promociones/${oferta.id}`, { activa: false });
    expect(pausada.body).toMatchObject({ activa: false, estado: 'pausada' });
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, { activa: true })).body.estado).toBe('vigente');
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, {})).status).toBe(400);
    // Una vencida no se reactiva sin cambiar la fecha de fin.
    await e.pool.query('UPDATE promociones SET desde = $2, hasta = $3, activa = FALSE WHERE id = $1', [oferta.id, sumarDias(HOY, -10), AYER]);
    expect((await api.get(admin, '/api/promociones')).body.find((p: { id: number }) => p.id === oferta.id).estado).toBe('pausada');
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, { activa: true })).status).toBe(400);
    expect((await api.patch(admin, `/api/promociones/${oferta.id}`, { activa: true, hasta: MANANA })).body.estado).toBe('vigente');
    expect((await api.patch(admin, '/api/promociones/99999999', { activa: false })).status).toBe(404);
  });

  it('solo se borra una oferta que todavía no empezó; una que ya rigió se pausa', async () => {
    const programada = (await crearOferta(await nuevoProducto(1000), 900, MANANA, EN_UNA_SEMANA)).body;
    expect((await api.delete(admin, `/api/promociones/${programada.id}`)).status).toBe(204);
    expect((await api.get(admin, '/api/promociones')).body.some((p: { id: number }) => p.id === programada.id)).toBe(false);
    const vigente = (await crearOferta(await nuevoProducto(1000), 900)).body;
    const res = await api.delete(admin, `/api/promociones/${vigente.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PROMOCION_EN_USO');
  });

  it('solo quien gestiona los precios las administra; el comercio, el vendedor y quien no inició sesión, no', async () => {
    const id = await nuevoProducto(1000);
    expect((await api.post(pepe, '/api/promociones', { productoId: id, precioPromocional: 900, desde: HOY, hasta: HOY })).status).toBe(403);
    expect((await api.post(vendedor, '/api/promociones', { productoId: id, precioPromocional: 900, desde: HOY, hasta: HOY })).status).toBe(403);
    expect((await api.get(pepe, '/api/promociones')).status).toBe(403);
    expect((await request(e.app).get('/api/promociones')).status).toBe(401);
  });

  it('un administrador de otra distribuidora no las ve ni las toca', async () => {
    const oferta = (await crearOferta(await nuevoProducto(1000), 900)).body;
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra distribuidora de ofertas') RETURNING id");
    const { insertarUsuario } = await import('./ayudantes.js');
    await insertarUsuario(e.pool, { email: 'admin.otra.ofertas@example.com', rol: 'admin', distribuidoraId: rows[0].id });
    const otro = await iniciarSesion(e.app, 'admin.otra.ofertas@example.com');
    expect((await api.get(otro, '/api/promociones')).body).toEqual([]);
    expect((await api.patch(otro, `/api/promociones/${oferta.id}`, { activa: false })).status).toBe(404);
    expect((await api.delete(otro, `/api/promociones/${oferta.id}`)).status).toBe(404);
  });
});

describe('las ofertas en el catálogo y en los pedidos', () => {
  it('el comercio ve el precio de oferta, el normal y hasta cuándo rige; lo programado, pausado o vencido no se ve', async () => {
    const enOferta = await nuevoProducto(1000);
    const programada = await nuevoProducto(1000);
    const pausada = await nuevoProducto(1000);
    const vencida = await nuevoProducto(1000);
    await crearOferta(enOferta, 750);
    await crearOferta(programada, 750, MANANA, EN_UNA_SEMANA);
    const idPausada = (await crearOferta(pausada, 750)).body.id;
    await api.patch(admin, `/api/promociones/${idPausada}`, { activa: false });
    const idVencida = (await crearOferta(vencida, 750)).body.id;
    await e.pool.query('UPDATE promociones SET desde = $2, hasta = $3 WHERE id = $1', [idVencida, sumarDias(HOY, -10), AYER]);

    const todo = await catalogo(pepe);
    const de = (id: number) => todo.find((p) => p.id === id)!;
    expect(de(enOferta)).toMatchObject({ precio: '750.00', precioNormal: '1000.00', ofertaHasta: EN_UNA_SEMANA });
    for (const id of [programada, pausada, vencida]) {
      expect(de(id).precio).toBe('1000.00');
      expect(de(id).precioNormal).toBeUndefined();
    }
  });

  it('el filtro de ofertas deja solo los productos en oferta hoy', async () => {
    const enOferta = await nuevoProducto(2000);
    const normal = await nuevoProducto(2000);
    await crearOferta(enOferta, 1500);
    const soloOfertas = await catalogo(pepe, '&ofertas=1');
    expect(soloOfertas.map((p) => p.id)).toContain(enOferta);
    expect(soloOfertas.map((p) => p.id)).not.toContain(normal);
    expect(soloOfertas.every((p) => p.precioNormal !== undefined)).toBe(true);
    expect((await catalogo(pepe)).map((p) => p.id)).toContain(normal);
  });

  it('si el precio normal baja por debajo del de oferta, la oferta deja de tener efecto', async () => {
    const id = await nuevoProducto(1000);
    const oferta = (await crearOferta(id, 900)).body;
    await e.pool.query('UPDATE productos SET precio = 850 WHERE id = $1', [id]);
    const producto = (await catalogo(pepe)).find((p) => p.id === id)!;
    expect(producto).toMatchObject({ precio: '850.00' });
    expect(producto.precioNormal).toBeUndefined();
    expect((await api.get(admin, '/api/promociones')).body.find((p: { id: number }) => p.id === oferta.id).estado).toBe('sin_efecto');
  });

  it('el pedido se arma con el precio de oferta y lo guarda; con el precio normal esperado avisa que cambió', async () => {
    const id = await nuevoProducto(1000);
    await crearOferta(id, 800);
    const viejo = await pedir(pepe, id, { precioEsperado: '1000.00' });
    expect(viejo.status).toBe(409);
    expect(viejo.body.error.codigo).toBe('PRECIOS_ACTUALIZADOS');
    expect(viejo.body.error.detalles[0]).toMatchObject({ precioAnterior: '1000.00', precioActual: '800.00' });
    const res = await pedir(pepe, id, { precioEsperado: '800.00' });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe('1600.00');
    expect(res.body.lineas[0].precioUnitario).toBe('800.00');
  });

  it('un pedido hecho con la oferta sigue valiendo aunque la oferta termine: no queda «a revisar» por cambio de precio', async () => {
    const id = await nuevoProducto(1000);
    const oferta = (await crearOferta(id, 800)).body;
    const pedido = (await pedir(pepe, id)).body;
    expect(pedido.total).toBe('1600.00');
    // La oferta termina (y el pedido se hizo ayer, cuando regía).
    await e.pool.query('UPDATE promociones SET desde = $2, hasta = $3 WHERE id = $1', [oferta.id, sumarDias(HOY, -3), AYER]);
    await e.pool.query("UPDATE pedidos SET creado_en = NOW() - INTERVAL '1 day' WHERE id = $1", [pedido.id]);
    // (Don Pepe puede tener deuda vencida según el día en que corra la prueba: el control de deuda se autoriza, lo que se mira acá es el precio.)
    const confirmar = await api.post(admin, `/api/pedidos/${pedido.id}/confirmar`, { autorizar: ['deuda_vencida'] });
    expect(confirmar.status).toBe(200);
    expect(confirmar.body.confirmado).toBe(true);
    expect(confirmar.body.pedido.total).toBe('1600.00');
  });

  it('un pedido hecho con el precio normal y una oferta que aparece después sí queda marcado por el cambio de precio', async () => {
    const id = await nuevoProducto(1000);
    const pedido = (await pedir(pepe, id)).body;
    expect(pedido.total).toBe('2000.00');
    await crearOferta(id, 800);
    const confirmar = await api.post(admin, `/api/pedidos/${pedido.id}/confirmar`);
    expect(confirmar.status).toBe(200);
    expect(confirmar.body.confirmado).toBe(false);
    expect(confirmar.body.pedido.estado).toBe('revisar');
  });

  it('repetir un pedido usa el precio de hoy: el de oferta si está en oferta', async () => {
    const id = await nuevoProducto(1000);
    const pedido = (await pedir(pepe, id)).body;
    await e.pool.query("UPDATE pedidos SET estado = 'entregado' WHERE id = $1", [pedido.id]);
    await crearOferta(id, 700);
    const repetir = await api.get(pepe, `/api/pedidos/${pedido.id}/repetir`);
    expect(repetir.status).toBe(200);
    expect(repetir.body.lineas.find((l: { productoId: number }) => l.productoId === id).precio).toBe('700.00');
  });
});

describe('promociones de varios productos (por lote)', () => {
  const crearLote = (productoIds: number[], extra: Record<string, unknown> = {}) =>
    api.post(admin, '/api/promociones/lote', { productoIds, descuento: 15, desde: HOY, hasta: EN_UNA_SEMANA, ...extra });
  const OTRO_LOTE = '6f1f2f9e-1111-4222-8333-444455556666';

  it('pone varios productos en oferta con el mismo descuento: cada uno con su precio, redondeado al peso', async () => {
    const [a, b, c] = [await nuevoProducto(1000), await nuevoProducto(24900), await nuevoProducto(333)];
    const res = await crearLote([a, b, c], { descuento: 15, titulo: '  Semana de las bebidas ' });
    expect(res.status).toBe(201);
    const lista = res.body as { productoId: number; precioPromocional: string; descuento: number; estado: string; lote: string; titulo: string }[];
    expect(lista).toHaveLength(3);
    expect(new Set(lista.map((p) => p.lote)).size).toBe(1);
    expect(lista.every((p) => p.titulo === 'Semana de las bebidas' && p.estado === 'vigente')).toBe(true);
    const de = (id: number) => lista.find((p) => p.productoId === id)!;
    expect(de(a).precioPromocional).toBe('850.00');
    expect(de(b).precioPromocional).toBe('21165.00');
    expect(de(c).precioPromocional).toBe('283.00'); // 283,05 → al peso
    // El comercio ve los tres en oferta.
    const catalogoOfertas = (await catalogo(pepe, '&ofertas=1')).map((p) => p.id);
    expect(catalogoOfertas).toEqual(expect.arrayContaining([a, b, c]));
  });

  it('es todo o nada: si uno ya tiene otra oferta en esas fechas, no se carga ninguno y dice cuál', async () => {
    const [a, b] = [await nuevoProducto(1000), await nuevoProducto(1000)];
    await crearOferta(b, 900);
    const antes = (await api.get(admin, '/api/promociones')).body.length;
    const res = await crearLote([a, b]);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PROMOCION_SUPERPUESTA');
    expect(res.body.error.mensaje).toContain('Producto en oferta');
    expect((await api.get(admin, '/api/promociones')).body).toHaveLength(antes);
  });

  it('valida el descuento, las fechas y los productos', async () => {
    const a = await nuevoProducto(1000);
    expect((await crearLote([a], { descuento: 0 })).status).toBe(400);
    expect((await crearLote([a], { descuento: 99 })).status).toBe(400);
    expect((await crearLote([a], { descuento: 'mucho' })).status).toBe(400);
    expect((await crearLote([], {})).status).toBe(400);
    expect((await crearLote([a], { desde: EN_UNA_SEMANA, hasta: HOY })).status).toBe(400);
    expect((await crearLote([a], { desde: sumarDias(HOY, -10), hasta: AYER })).status).toBe(400);
    expect((await crearLote([a, 99999999])).status).toBe(404);
    // Un descuento tan chico que no baja el precio.
    const barato = await nuevoProducto(10);
    const chico = await crearLote([barato], { descuento: 1 });
    expect(chico.status).toBe(400);
    expect(chico.body.error.mensaje).toContain('el precio no baja');
    await e.pool.query('UPDATE productos SET activo = FALSE WHERE id = $1', [a]);
    expect((await crearLote([a])).status).toBe(400);
  });

  it('el mismo producto repetido en la selección se carga una sola vez', async () => {
    const a = await nuevoProducto(1000);
    const res = await crearLote([a, a, a]);
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(1);
  });

  it('se pausa, se activa, se cambia el descuento y las fechas de todo el lote juntos', async () => {
    const [a, b] = [await nuevoProducto(1000), await nuevoProducto(2000)];
    const lote = (await crearLote([a, b], { descuento: 10 })).body[0].lote as string;
    const pausado = await api.patch(admin, `/api/promociones/lote/${lote}`, { activa: false });
    expect(pausado.status).toBe(200);
    expect(pausado.body.map((p: { estado: string }) => p.estado)).toEqual(['pausada', 'pausada']);
    expect((await catalogo(pepe, '&ofertas=1')).map((p) => p.id)).not.toContain(a);
    const activo = await api.patch(admin, `/api/promociones/lote/${lote}`, { activa: true, descuento: 20, hasta: sumarDias(HOY, 30), titulo: 'Liquidación' });
    expect(activo.status).toBe(200);
    const porProducto = Object.fromEntries(activo.body.map((p: { productoId: number; precioPromocional: string }) => [p.productoId, p.precioPromocional]));
    expect(porProducto).toEqual({ [a]: '800.00', [b]: '1600.00' });
    expect(activo.body.every((p: { hasta: string; titulo: string; estado: string }) => p.hasta === sumarDias(HOY, 30) && p.titulo === 'Liquidación' && p.estado === 'vigente')).toBe(true);
    // Se le puede sacar el título.
    expect((await api.patch(admin, `/api/promociones/lote/${lote}`, { titulo: '' })).body[0].titulo).toBeNull();
    expect((await api.patch(admin, `/api/promociones/lote/${lote}`, {})).status).toBe(400);
    expect((await api.patch(admin, `/api/promociones/lote/${lote}`, { descuento: 0 })).status).toBe(400);
    expect((await api.patch(admin, '/api/promociones/lote/no-es-un-uuid', { activa: false })).status).toBe(400);
    expect((await api.patch(admin, `/api/promociones/lote/${OTRO_LOTE}`, { activa: false })).status).toBe(404);
  });

  it('al reactivar un lote, no puede chocar con otra oferta que se cargó mientras estaba pausado', async () => {
    const [a, b] = [await nuevoProducto(1000), await nuevoProducto(1000)];
    const lote = (await crearLote([a, b])).body[0].lote as string;
    await api.patch(admin, `/api/promociones/lote/${lote}`, { activa: false });
    await crearOferta(b, 800);
    const res = await api.patch(admin, `/api/promociones/lote/${lote}`, { activa: true });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PROMOCION_SUPERPUESTA');
  });

  it('solo se borra un lote que todavía no empezó', async () => {
    const [a, b] = [await nuevoProducto(1000), await nuevoProducto(1000)];
    const programado = (await crearLote([a, b], { desde: MANANA, hasta: EN_UNA_SEMANA })).body[0].lote as string;
    expect((await api.delete(admin, `/api/promociones/lote/${programado}`)).status).toBe(204);
    expect((await api.get(admin, '/api/promociones')).body.some((p: { lote: string }) => p.lote === programado)).toBe(false);
    const vigente = (await crearLote([a, b])).body[0].lote as string;
    const res = await api.delete(admin, `/api/promociones/lote/${vigente}`);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PROMOCION_EN_USO');
    expect((await api.delete(admin, `/api/promociones/lote/${OTRO_LOTE}`)).status).toBe(404);
  });

  it('solo quien gestiona precios las carga; otra distribuidora no ve ni toca el lote', async () => {
    const a = await nuevoProducto(1000);
    expect((await api.post(vendedor, '/api/promociones/lote', { productoIds: [a], descuento: 10, desde: HOY, hasta: HOY })).status).toBe(403);
    expect((await api.post(pepe, '/api/promociones/lote', { productoIds: [a], descuento: 10, desde: HOY, hasta: HOY })).status).toBe(403);
    const lote = (await crearLote([a])).body[0].lote as string;
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra distribuidora de lotes') RETURNING id");
    const { insertarUsuario } = await import('./ayudantes.js');
    await insertarUsuario(e.pool, { email: 'admin.otra.lotes@example.com', rol: 'admin', distribuidoraId: rows[0].id });
    const otro = await iniciarSesion(e.app, 'admin.otra.lotes@example.com');
    expect((await api.patch(otro, `/api/promociones/lote/${lote}`, { activa: false })).status).toBe(404);
    expect((await api.delete(otro, `/api/promociones/lote/${lote}`)).status).toBe(404);
    expect((await api.post(otro, '/api/promociones/lote', { productoIds: [a], descuento: 10, desde: HOY, hasta: HOY })).status).toBe(404);
  });
});

describe('imagen y vista del comercio de las promociones', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const subir = (s: SesionDePrueba, ruta: string, cuerpo: Buffer = PNG, tipo = 'image/png') => request(e.app).put(ruta).set(conToken(s.token)).set('Content-Type', tipo).send(cuerpo);
  const crearLote = (productoIds: number[], extra: Record<string, unknown> = {}) => api.post(admin, '/api/promociones/lote', { productoIds, descuento: 15, desde: HOY, hasta: EN_UNA_SEMANA, ...extra });

  it('se le pone un afiche a una oferta suelta y a un lote (todas las ofertas lo comparten), se reemplaza y se quita', async () => {
    const a = await nuevoProducto(1000);
    const suelta = (await crearOferta(a, 800)).body;
    expect(suelta.imagenUrl).toBeNull();
    const conImagen = await subir(admin, `/api/promociones/${suelta.id}/imagen`);
    expect(conImagen.status).toBe(200);
    expect(conImagen.body.imagenUrl).toMatch(/^\/uploads\/productos\/.+\.png$/);
    expect((await request(e.app).get(conImagen.body.imagenUrl)).status).toBe(200);
    const reemplazada = await subir(admin, `/api/promociones/${suelta.id}/imagen`);
    expect(reemplazada.body.imagenUrl).not.toBe(conImagen.body.imagenUrl);
    expect((await request(e.app).get(conImagen.body.imagenUrl)).status).toBe(404); // la anterior se borró
    expect((await api.delete(admin, `/api/promociones/${suelta.id}/imagen`)).body.imagenUrl).toBeNull();

    const [c, d] = [await nuevoProducto(1000), await nuevoProducto(1000)];
    const lote = (await crearLote([c, d], { titulo: 'Con afiche' })).body[0].lote as string;
    const conAfiche = await subir(admin, `/api/promociones/lote/${lote}/imagen`);
    expect(conAfiche.status).toBe(200);
    expect(new Set(conAfiche.body.map((p: { imagenUrl: string }) => p.imagenUrl)).size).toBe(1);
    expect(conAfiche.body.every((p: { imagenUrl: string | null }) => p.imagenUrl !== null)).toBe(true);
    const sinAfiche = await api.delete(admin, `/api/promociones/lote/${lote}/imagen`);
    expect(sinAfiche.body.every((p: { imagenUrl: string | null }) => p.imagenUrl === null)).toBe(true);
  });

  it('rechaza lo que no es una imagen y a quien no gestiona precios; un administrador ajeno no la toca', async () => {
    const oferta = (await crearOferta(await nuevoProducto(1000), 800)).body;
    expect((await subir(admin, `/api/promociones/${oferta.id}/imagen`, Buffer.from('no soy una imagen'), 'image/png')).status).toBe(415);
    expect((await subir(admin, `/api/promociones/${oferta.id}/imagen`, Buffer.from('texto'), 'text/plain')).status).toBe(415);
    expect((await subir(vendedor, `/api/promociones/${oferta.id}/imagen`)).status).toBe(403);
    expect((await subir(pepe, `/api/promociones/${oferta.id}/imagen`)).status).toBe(403);
    expect((await subir(admin, '/api/promociones/99999999/imagen')).status).toBe(404);
    expect((await subir(admin, '/api/promociones/lote/6f1f2f9e-1111-4222-8333-444455556666/imagen')).status).toBe(404);
  });

  it('el comercio ve las promociones vigentes agrupadas (una por lote o por oferta suelta) con su afiche, descuento y hasta cuándo', async () => {
    const [suelta, l1, l2, programada] = [await nuevoProducto(1000), await nuevoProducto(2000), await nuevoProducto(2000), await nuevoProducto(1000)];
    await crearOferta(suelta, 900);
    await crearOferta(programada, 800, MANANA, EN_UNA_SEMANA);
    const lote = (await crearLote([l1, l2], { titulo: 'Semana de prueba', descuento: 20 })).body[0].lote as string;
    await subir(admin, `/api/promociones/lote/${lote}/imagen`);
    const res = await api.get(pepe, '/api/catalogo/campanas');
    expect(res.status).toBe(200);
    const campanas = res.body as { clave: string; titulo: string; imagenUrl: string | null; descuentoMin: number; descuentoMax: number; hasta: string; cantidadProductos: number }[];
    const delLote = campanas.find((c) => c.clave === `l:${lote}`)!;
    expect(delLote).toMatchObject({ titulo: 'Semana de prueba', descuentoMin: 20, descuentoMax: 20, hasta: EN_UNA_SEMANA, cantidadProductos: 2 });
    expect(delLote.imagenUrl).toMatch(/^\/uploads\/productos\//);
    const sueltas = campanas.filter((c) => c.clave.startsWith('p:'));
    expect(sueltas.some((c) => c.titulo.startsWith('Producto en oferta') && c.descuentoMax === 10)).toBe(true);
    expect(campanas.every((c) => c.cantidadProductos >= 1)).toBe(true);
    // La que tiene afiche propio va primera, antes que las ofertas sueltas.
    expect(campanas[0]!.clave).toBe(`l:${lote}`);
    expect((await request(e.app).get('/api/catalogo/campanas')).status).toBe(401);
  });

  it('una oferta suelta puede llevar nombre propio, que es el de su promoción en el comercio', async () => {
    const p = await nuevoProducto(1000);
    const res = await api.post(admin, '/api/promociones', { productoId: p, precioPromocional: 700, desde: HOY, hasta: EN_UNA_SEMANA, titulo: '  Liquidación de fin de mes ' });
    expect(res.status).toBe(201);
    expect(res.body.titulo).toBe('Liquidación de fin de mes');
    const campanas = (await api.get(pepe, '/api/catalogo/campanas')).body as { clave: string; titulo: string }[];
    expect(campanas.find((c) => c.clave === `p:${res.body.id}`)?.titulo).toBe('Liquidación de fin de mes');
  });

  it('el catálogo se filtra por promoción (lote u oferta suelta) y por etiqueta, y trae el precio sin IVA', async () => {
    const [x, y, z] = [await nuevoProducto(1210), await nuevoProducto(1210), await nuevoProducto(1210)];
    const lote = (await crearLote([x, y], { descuento: 50 })).body[0].lote as string;
    const suelta = (await crearOferta(z, 1000)).body;
    const delLote = (await api.get(pepe, `/api/catalogo?limite=200&campana=l:${lote}`)).body.datos as { id: number; precio: string; precioNeto: string }[];
    expect(delLote.map((p) => p.id).sort()).toEqual([x, y].sort());
    expect(delLote[0]).toMatchObject({ precio: '605.00', precioNeto: '500.00' }); // 1210 − 50%, sin el 21% de IVA
    const deLaSuelta = (await api.get(pepe, `/api/catalogo?limite=200&campana=p:${suelta.id}`)).body.datos as { id: number }[];
    expect(deLaSuelta.map((p) => p.id)).toEqual([z]);
    expect((await api.get(pepe, '/api/catalogo?campana=cualquiera')).status).toBe(400);
    // Etiquetas: se filtra y se listan solo las que tienen productos activos.
    const etiqueta = (await api.post(admin, '/api/etiquetas', { nombre: `Etiqueta de comercio ${Date.now() % 100000}` })).body;
    await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [x] });
    const vacia = (await api.post(admin, '/api/etiquetas', { nombre: `Etiqueta vacía ${Date.now() % 100000}` })).body;
    expect((await api.get(pepe, `/api/catalogo?limite=200&etiquetaId=${etiqueta.id}`)).body.datos.map((p: { id: number }) => p.id)).toEqual([x]);
    const visibles = (await api.get(pepe, '/api/catalogo/etiquetas')).body as { id: number; cantidadProductos: number }[];
    expect(visibles.find((t) => t.id === etiqueta.id)).toMatchObject({ cantidadProductos: 1 });
    expect(visibles.some((t) => t.id === vacia.id)).toBe(false);
  });

  it('la portada trae cada categoría con una muestra de sus productos y el total', async () => {
    const res = await api.get(pepe, '/api/catalogo/secciones?limite=2');
    expect(res.status).toBe(200);
    const secciones = res.body as { categoriaId: number | null; nombre: string; total: number; productos: { id: number }[] }[];
    expect(secciones.length).toBeGreaterThan(1);
    for (const s of secciones) {
      expect(s.productos.length).toBeLessThanOrEqual(2);
      expect(s.productos.length).toBeLessThanOrEqual(s.total);
    }
    expect(secciones.some((s) => s.total > s.productos.length)).toBe(true);
    expect((await api.get(pepe, '/api/catalogo/secciones?limite=0')).status).toBe(400);
  });

  it('el comercio ve primero sus pedidos en curso y después el resto cuando no filtra por estado', async () => {
    const mio = await e.pool.query("SELECT id, estado FROM pedidos WHERE comercio_id = (SELECT comercio_id FROM usuarios WHERE email = 'kiosco.don.pepe@example.com') ORDER BY creado_en DESC, id DESC");
    const res = (await api.get(pepe, '/api/pedidos?limite=100')).body.datos as { id: number; estado: string }[];
    const curso = ['pendiente', 'revisar', 'confirmado', 'preparado'];
    const primerosNoCurso = res.findIndex((p) => !curso.includes(p.estado));
    if (primerosNoCurso >= 0) expect(res.slice(primerosNoCurso).every((p) => !curso.includes(p.estado))).toBe(true);
    expect(res.length).toBe(mio.rows.length);
    // Filtrando por estado, sigue el orden de siempre (más nuevo primero).
    const entregados = (await api.get(pepe, '/api/pedidos?limite=100&estado=entregado')).body.datos as { id: number }[];
    expect(entregados.map((p) => p.id)).toEqual(mio.rows.filter((r) => r.estado === 'entregado').map((r) => r.id));
  });
});
