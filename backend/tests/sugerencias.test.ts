import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calcularSugerencias, type PedidoHistorico } from '../src/dominio/sugerencias.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

describe('cálculo del pedido sugerido', () => {
  const pedido = (fecha: string, ...lineas: [number, number][]): PedidoHistorico => ({ fecha, lineas: lineas.map(([productoId, cantidad]) => ({ productoId, cantidad })) });

  it('sugiere lo que ya le toca según su ritmo y la cantidad que suele pedir', () => {
    // La yerba (1) la pide cada 7 días, de a 6; hoy es 2026-10-12 y el último fue el 05/10: le toca.
    const historia = [pedido('2026-10-05', [1, 6], [2, 2]), pedido('2026-09-28', [1, 6], [2, 4]), pedido('2026-09-21', [1, 8]), pedido('2026-09-14', [1, 6], [2, 2])];
    const sugeridas = calcularSugerencias(historia, '2026-10-12');
    expect(sugeridas[0]).toMatchObject({ productoId: 1, cantidad: 6, veces: 4, cadaDias: 7, hace: 7, puntaje: 1 });
  });

  it('no sugiere lo que pidió hace poco, lo que dejó de pedir ni lo que casi nunca pide', () => {
    const historia = [pedido('2026-10-11', [1, 6]), pedido('2026-10-04', [1, 6]), pedido('2026-09-27', [1, 6]), pedido('2026-09-20', [1, 6], [3, 1]), pedido('2026-05-01', [4, 2]), pedido('2026-04-24', [4, 2]), pedido('2026-04-17', [4, 2])];
    const ids = calcularSugerencias(historia, '2026-10-12').map((s) => s.productoId);
    expect(ids).not.toContain(1); // lo pidió ayer: todavía no toca
    expect(ids).not.toContain(3); // una sola vez
    expect(ids).not.toContain(4); // hace meses que no lo pide: lo dejó
  });

  it('con poca historia no sugiere nada, y ordena primero lo más atrasado', () => {
    expect(calcularSugerencias([pedido('2026-10-05', [1, 6]), pedido('2026-09-28', [1, 6])], '2026-10-12')).toEqual([]);
    const historia = [pedido('2026-10-02', [1, 6], [2, 3]), pedido('2026-09-25', [1, 6], [2, 3]), pedido('2026-09-18', [1, 6]), pedido('2026-09-04', [2, 3]), pedido('2026-08-28', [2, 3]), pedido('2026-08-21', [1, 6])];
    const sugeridas = calcularSugerencias(historia, '2026-10-12');
    expect(sugeridas.map((s) => s.productoId)).toEqual(sugeridas.slice().sort((a, b) => b.puntaje - a.puntaje).map((s) => s.productoId));
  });

  it('un producto que siempre pidió el mismo día no tiene ritmo que medir', () => {
    const historia = [pedido('2026-10-05', [1, 1]), pedido('2026-10-05', [1, 1]), pedido('2026-10-05', [1, 1])];
    expect(calcularSugerencias(historia, '2026-10-12')).toEqual([]);
  });
});

describe('pedido sugerido (API)', () => {
  let e: Entorno;
  let admin: SesionDePrueba;
  let n = 0;
  beforeAll(async () => {
    e = await crearEntorno();
    admin = await iniciarSesion(e.app, 'admin@marquez.test');
  });
  afterAll(async () => {
    await e.cerrar();
  });
  const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);
  const nuevoComercio = async () => {
    n++;
    const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, limite_credito) VALUES ($1, $2, NULL) RETURNING id', [await distribuidoraId(), `Comercio sugerencias ${n}`]);
    await insertarUsuario(e.pool, { email: `sugerencias${n}@example.com`, rol: 'comercio', comercioId: rows[0].id });
    return { id: rows[0].id as number, sesion: await iniciarSesion(e.app, `sugerencias${n}@example.com`) };
  };
  const nuevoProducto = async (stock = 500): Promise<number> => (await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, 1000, 21, $3) RETURNING id', [await distribuidoraId(), `Producto sugerido ${++n}`, stock])).rows[0].id;
  /** Un pedido del comercio con `lineas`, hecho hace `dias` días. */
  const pedirHace = async (c: { sesion: SesionDePrueba }, dias: number, lineas: { productoId: number; cantidad: number }[]) => {
    const res = await request(e.app).post('/api/pedidos').set(conToken(c.sesion.token)).send({ lineas });
    expect(res.status).toBe(201);
    await e.pool.query("UPDATE pedidos SET creado_en = NOW() - ($2 || ' days')::interval WHERE id = $1", [res.body.id, String(dias)]);
  };
  const sugerido = (s: SesionDePrueba) => request(e.app).get('/api/sugerencias/pedido').set(conToken(s.token));

  it('con poca historia avisa que falta, sin sugerir nada', async () => {
    const c = await nuevoComercio();
    const p = await nuevoProducto();
    await pedirHace(c, 10, [{ productoId: p, cantidad: 2 }]);
    const res = await sugerido(c.sesion);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ pedidosAnalizados: 1, faltaHistoria: true, sugerencias: [] });
  });

  it('sugiere los productos habituales que ya le tocan, con la cantidad típica, el motivo y el precio de hoy; deja afuera los sin stock', async () => {
    const c = await nuevoComercio();
    const [yerba, galletitas, agotado] = [await nuevoProducto(), await nuevoProducto(), await nuevoProducto()];
    // Cada 7 días, durante un mes: el último, hace 7 días.
    for (const dias of [28, 21, 14, 7]) await pedirHace(c, dias, [{ productoId: yerba, cantidad: 6 }, { productoId: agotado, cantidad: 1 }, ...(dias === 7 ? [] : [{ productoId: galletitas, cantidad: 2 }])]);
    await e.pool.query('UPDATE productos SET stock = 0, stock_reservado = 0 WHERE id = $1', [agotado]);
    const res = await sugerido(c.sesion);
    expect(res.status).toBe(200);
    expect(res.body.faltaHistoria).toBe(false);
    expect(res.body.pedidosAnalizados).toBe(4);
    const ids = res.body.sugerencias.map((s: { producto: { id: number } }) => s.producto.id);
    expect(ids).toContain(yerba);
    expect(ids).not.toContain(agotado); // sin stock: no se puede pedir
    const delaYerba = res.body.sugerencias.find((s: { producto: { id: number } }) => s.producto.id === yerba);
    expect(delaYerba).toMatchObject({ cantidad: 6, motivo: 'Lo pedís cada 7 días · el último fue hace 7 días', producto: { precio: '1000.00' } });
    expect(delaYerba.producto).not.toHaveProperty('stock'); // el comercio no ve cantidades de stock
  });

  it('cada comercio ve solo lo suyo; el personal y quien no inició sesión no acceden', async () => {
    const c = await nuevoComercio();
    expect((await sugerido(c.sesion)).body.pedidosAnalizados).toBe(0);
    expect((await sugerido(admin)).status).toBe(403);
    expect((await request(e.app).get('/api/sugerencias/pedido')).status).toBe(401);
  });
});
