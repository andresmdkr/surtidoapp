import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let pepe: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
  put: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).put(ruta).set(conToken(s.token)).send(cuerpo),
  delete: (s: SesionDePrueba, ruta: string) => request(e.app).delete(ruta).set(conToken(s.token)),
};

const nombreUnico = (base: string): string => `${base} ${++n}-${Date.now() % 100000}`;
async function nuevoProducto(extra: { activo?: boolean } = {}): Promise<number> {
  const distribuidoraId = Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras WHERE NOT es_plataforma')).rows[0].id);
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock, activo) VALUES ($1, $2, 1000, 21, 10, $3) RETURNING id', [distribuidoraId, nombreUnico('Producto con etiqueta'), extra.activo ?? true]);
  return rows[0].id;
}
const crearEtiqueta = async (nombre = nombreUnico('Etiqueta')): Promise<{ id: number; nombre: string; cantidadProductos: number }> => (await api.post(admin, '/api/etiquetas', { nombre })).body;
const etiquetasDe = async (productoId: number): Promise<string[]> => ((await api.get(admin, `/api/productos/${productoId}`)).body.etiquetas as { nombre: string }[]).map((x) => x.nombre);

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
  pepe = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
});
afterAll(async () => {
  await e.cerrar();
});

describe('etiquetas de productos', () => {
  it('se crean, se listan en orden con su cantidad de productos y se renombran', async () => {
    const res = await api.post(admin, '/api/etiquetas', { nombre: '  Arcor ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Arcor', cantidadProductos: 0 });
    const lista = (await api.get(admin, '/api/etiquetas')).body as { id: number; nombre: string }[];
    expect(lista.map((x) => x.nombre)).toContain('Arcor');
    const renombrada = await api.patch(admin, `/api/etiquetas/${res.body.id}`, { nombre: 'Arcor y Bagley' });
    expect(renombrada.status).toBe(200);
    expect(renombrada.body.nombre).toBe('Arcor y Bagley');
    expect((await api.patch(admin, '/api/etiquetas/99999999', { nombre: 'X nombre' })).status).toBe(404);
  });

  it('no admite nombres repetidos (sin distinguir mayúsculas), cortos o largos', async () => {
    await crearEtiqueta('Sin TACC');
    const repetida = await api.post(admin, '/api/etiquetas', { nombre: 'sin tacc' });
    expect(repetida.status).toBe(409);
    expect(repetida.body.error.codigo).toBe('ETIQUETA_EN_USO');
    const otra = await crearEtiqueta();
    expect((await api.patch(admin, `/api/etiquetas/${otra.id}`, { nombre: 'SIN TACC' })).status).toBe(409);
    expect((await api.post(admin, '/api/etiquetas', { nombre: 'a' })).status).toBe(400);
    expect((await api.post(admin, '/api/etiquetas', { nombre: 'x'.repeat(41) })).status).toBe(400);
    expect((await api.post(admin, '/api/etiquetas', {})).status).toBe(400);
  });

  it('se ponen y se sacan a varios productos de una vez, y la cantidad cuenta solo los productos activos', async () => {
    const [a, b, c] = [await nuevoProducto(), await nuevoProducto(), await nuevoProducto({ activo: false })];
    const etiqueta = await crearEtiqueta();
    const res = await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [a, b, c, a] });
    expect(res.status).toBe(200);
    expect(res.body.cantidadProductos).toBe(2); // el inactivo no cuenta
    expect(await etiquetasDe(a)).toEqual([etiqueta.nombre]);
    const quitada = await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { quitar: [a] });
    expect(quitada.body.cantidadProductos).toBe(1);
    expect(await etiquetasDe(a)).toEqual([]);
    expect((await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, {})).status).toBe(400);
    expect((await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [99999999] })).status).toBe(404);
    expect((await api.put(admin, '/api/etiquetas/99999999/productos', { agregar: [a] })).status).toBe(404);
  });

  it('al crear o editar un producto se le indican sus etiquetas (se reemplazan por la lista)', async () => {
    const [x, y] = [await crearEtiqueta(), await crearEtiqueta()];
    const creado = await api.post(admin, '/api/productos', { nombre: nombreUnico('Con etiquetas'), precio: '1500', etiquetaIds: [x.id, y.id, x.id] });
    expect(creado.status).toBe(201);
    expect(creado.body.etiquetas.map((t: { id: number }) => t.id).sort()).toEqual([x.id, y.id].sort());
    const editado = await api.patch(admin, `/api/productos/${creado.body.id}`, { etiquetaIds: [y.id] });
    expect(editado.status).toBe(200);
    expect(editado.body.etiquetas.map((t: { id: number }) => t.id)).toEqual([y.id]);
    // Sacarlas todas.
    expect((await api.patch(admin, `/api/productos/${creado.body.id}`, { etiquetaIds: [] })).body.etiquetas).toEqual([]);
    // Solo etiquetas que existen.
    expect((await api.patch(admin, `/api/productos/${creado.body.id}`, { etiquetaIds: [99999999] })).status).toBe(400);
    expect((await api.post(admin, '/api/productos', { nombre: nombreUnico('Mala etiqueta'), precio: '10', etiquetaIds: [99999999] })).status).toBe(400);
    // Cambiar otra cosa no toca las etiquetas.
    await api.patch(admin, `/api/productos/${creado.body.id}`, { etiquetaIds: [x.id] });
    expect((await api.patch(admin, `/api/productos/${creado.body.id}`, { nombre: nombreUnico('Renombrado') })).body.etiquetas.map((t: { id: number }) => t.id)).toEqual([x.id]);
  });

  it('la lista de productos se filtra por etiqueta y muestra las de cada producto', async () => {
    const [a, b] = [await nuevoProducto(), await nuevoProducto()];
    const etiqueta = await crearEtiqueta();
    await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [a] });
    const filtrados = (await api.get(admin, `/api/productos?etiquetaId=${etiqueta.id}&limite=100`)).body;
    expect(filtrados.datos.map((p: { id: number }) => p.id)).toEqual([a]);
    expect(filtrados.datos[0].etiquetas).toEqual([{ id: etiqueta.id, nombre: etiqueta.nombre }]);
    const todos = (await api.get(admin, '/api/productos?limite=100')).body.datos as { id: number; etiquetas: unknown[] }[];
    expect(todos.find((p) => p.id === b)?.etiquetas).toEqual([]);
  });

  it('al borrar una etiqueta los productos siguen, solo sin ella', async () => {
    const a = await nuevoProducto();
    const etiqueta = await crearEtiqueta();
    await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [a] });
    expect((await api.delete(admin, `/api/etiquetas/${etiqueta.id}`)).status).toBe(204);
    expect(await etiquetasDe(a)).toEqual([]);
    expect((await api.get(admin, `/api/productos/${a}`)).status).toBe(200);
    expect((await api.delete(admin, `/api/etiquetas/${etiqueta.id}`)).status).toBe(404);
  });

  it('solo las administra quien gestiona productos; el comercio no las ve en el catálogo', async () => {
    expect((await api.get(vendedor, '/api/etiquetas')).status).toBe(403);
    expect((await api.post(vendedor, '/api/etiquetas', { nombre: 'Del vendedor' })).status).toBe(403);
    expect((await api.get(pepe, '/api/etiquetas')).status).toBe(403);
    expect((await request(e.app).get('/api/etiquetas')).status).toBe(401);
    const etiqueta = await crearEtiqueta();
    const a = await nuevoProducto();
    await api.put(admin, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [a] });
    const catalogo = (await api.get(pepe, '/api/catalogo?limite=200')).body.datos as Record<string, unknown>[];
    expect(catalogo.find((p) => p.id === a)).not.toHaveProperty('etiquetas');
  });

  it('otra distribuidora no ve ni toca las etiquetas ni usa sus ids', async () => {
    const etiqueta = await crearEtiqueta();
    const a = await nuevoProducto();
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra distribuidora de etiquetas') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.otra.etiquetas@example.com', rol: 'admin', distribuidoraId: rows[0].id });
    const otro = await iniciarSesion(e.app, 'admin.otra.etiquetas@example.com');
    expect((await api.get(otro, '/api/etiquetas')).body).toEqual([]);
    expect((await api.patch(otro, `/api/etiquetas/${etiqueta.id}`, { nombre: 'Intento ajeno' })).status).toBe(404);
    expect((await api.delete(otro, `/api/etiquetas/${etiqueta.id}`)).status).toBe(404);
    expect((await api.put(otro, `/api/etiquetas/${etiqueta.id}/productos`, { agregar: [a] })).status).toBe(404);
    // Ni crear un producto propio con una etiqueta ajena.
    expect((await api.post(otro, '/api/productos', { nombre: 'Producto de la otra', precio: '10', etiquetaIds: [etiqueta.id] })).status).toBe(400);
    // El mismo nombre sí se puede repetir entre distribuidoras.
    expect((await api.post(otro, '/api/etiquetas', { nombre: etiqueta.nombre })).status).toBe(201);
  });
});
