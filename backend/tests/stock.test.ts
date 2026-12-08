import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conToken, crearEntorno, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
};
const crearProducto = async (extra: Record<string, unknown> = {}) =>
  (await api.post(admin, '/api/productos', { nombre: `Producto stock ${++n}`, codigo: `STK-${Date.now().toString(36)}-${n}`, precio: 1000, stockInicial: 10, stockMinimo: 3, ...extra })).body as { id: number; nombre: string; codigo: string };
const mover = (productoId: number, tipo: string, cantidad: number, motivo?: string, s = admin) =>
  api.post(s, '/api/stock/movimientos', { productoId, tipo, cantidad, ...(motivo ? { motivo } : {}) });
const stockDe = async (id: number): Promise<number> => (await api.get(admin, `/api/productos/${id}`)).body.stock;

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('permisos', () => {
  it('solo quien gestiona stock (administrador) puede ver y cargar movimientos', async () => {
    expect((await request(e.app).get('/api/stock/alertas')).status).toBe(401);
    for (const email of ['vendedor@marquez.test', 'repartidor@marquez.test', 'kiosco.don.pepe@example.com']) {
      const s = await iniciarSesion(e.app, email);
      expect((await api.get(s, '/api/stock/alertas')).status).toBe(403);
      expect((await api.get(s, '/api/stock/movimientos')).status).toBe(403);
      expect((await mover(1, 'ingreso', 5, undefined, s)).status).toBe(403);
    }
  });
});

describe('movimientos manuales', () => {
  it('un ingreso suma stock y queda registrado con saldo resultante, usuario y fecha', async () => {
    const p = await crearProducto();
    const res = await mover(p.id, 'ingreso', 15, 'Compra al proveedor');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ productoId: p.id, stockAnterior: 10, stockNuevo: 25, bajoMinimo: false });
    expect(await stockDe(p.id)).toBe(25);

    const { rows } = await e.pool.query('SELECT tipo, cantidad, stock_resultante, motivo, usuario_id FROM movimientos_stock WHERE producto_id = $1 ORDER BY id', [p.id]);
    expect(rows).toEqual([
      { tipo: 'ingreso', cantidad: 10, stock_resultante: 10, motivo: 'Stock inicial', usuario_id: admin.usuarioId },
      { tipo: 'ingreso', cantidad: 15, stock_resultante: 25, motivo: 'Compra al proveedor', usuario_id: admin.usuarioId },
    ]);
  });

  it('un ajuste puede sumar o restar, exige motivo y avisa si deja el stock en el mínimo', async () => {
    const p = await crearProducto({ stockMinimo: 5 });
    expect((await mover(p.id, 'ajuste', -2)).status).toBe(400); // sin motivo
    expect((await mover(p.id, 'ajuste', -2, 'ok')).status).toBe(400); // motivo demasiado corto

    const baja = await mover(p.id, 'ajuste', -5, 'Inventario físico: faltante');
    expect(baja.status).toBe(201);
    expect(baja.body).toMatchObject({ stockAnterior: 10, stockNuevo: 5, bajoMinimo: true });
    const sube = await mover(p.id, 'ajuste', 3, 'Inventario físico: sobrante');
    expect(sube.body).toMatchObject({ stockNuevo: 8, bajoMinimo: false });
  });

  it('una devolución suma stock', async () => {
    const p = await crearProducto();
    expect((await mover(p.id, 'devolucion', 4, 'Devolución del comercio')).body.stockNuevo).toBe(14);
  });

  it('no deja el stock en negativo', async () => {
    const p = await crearProducto({ stockInicial: 3 });
    const res = await mover(p.id, 'ajuste', -4, 'Descuento de más');
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('STOCK_INSUFICIENTE');
    expect(await stockDe(p.id)).toBe(3);
    const { rows } = await e.pool.query('SELECT 1 FROM movimientos_stock WHERE producto_id = $1', [p.id]);
    expect(rows).toHaveLength(1); // solo el inicial: el movimiento rechazado no dejó rastro
  });

  it('no deja el stock por debajo de lo reservado por pedidos confirmados', async () => {
    const p = await crearProducto({ stockInicial: 10 });
    await e.pool.query('UPDATE productos SET stock_reservado = 8 WHERE id = $1', [p.id]);
    const res = await mover(p.id, 'ajuste', -3, 'Rotura de mercadería');
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('STOCK_RESERVADO');
    expect((await mover(p.id, 'ajuste', -2, 'Rotura de mercadería')).status).toBe(201);
  });

  it('valida los datos de entrada', async () => {
    const p = await crearProducto();
    expect((await mover(p.id, 'ingreso', 0)).status).toBe(400);
    expect((await mover(p.id, 'ingreso', -5)).status).toBe(400);
    expect((await mover(p.id, 'devolucion', -1)).status).toBe(400);
    expect((await mover(p.id, 'ingreso', 2.5)).status).toBe(400);
    expect((await mover(p.id, 'ingreso', 1e9)).status).toBe(400);
    // El egreso por pedido lo genera solo el sistema al entregar un pedido.
    expect((await mover(p.id, 'egreso_pedido', -1, 'manual')).status).toBe(400);
    expect((await mover(p.id, 'otro', 1)).status).toBe(400);
    expect((await api.post(admin, '/api/stock/movimientos', { tipo: 'ingreso', cantidad: 1 })).status).toBe(400);
    expect((await mover(999999, 'ingreso', 1)).status).toBe(404);
    expect(await stockDe(p.id)).toBe(10);
  });

  it('deja constancia en la auditoría', async () => {
    const p = await crearProducto();
    await mover(p.id, 'ajuste', -2, 'Vencimiento');
    const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'stock.ajuste' AND entidad_id = $1", [p.id]);
    expect(rows[0].datos).toMatchObject({ cantidad: -2, stockAnterior: 10, stockNuevo: 8, motivo: 'Vencimiento' });
  });
});

describe('concurrencia', () => {
  it('descuentos simultáneos sobre el mismo producto nunca pierden ni inventan stock', async () => {
    const p = await crearProducto({ stockInicial: 10 });
    // 6 descuentos de 3 unidades a la vez: solo alcanzan para 3 (9 unidades); los otros 3 deben fallar.
    const respuestas = await Promise.all(Array.from({ length: 6 }, () => mover(p.id, 'ajuste', -3, 'Venta de mostrador')));
    const estados = respuestas.map((r) => r.status).sort();
    expect(estados).toEqual([201, 201, 201, 409, 409, 409]);
    expect(await stockDe(p.id)).toBe(1);

    // El stock resultante de cada movimiento encadena sin saltos: 10 → 7 → 4 → 1.
    const { rows } = await e.pool.query('SELECT cantidad, stock_resultante FROM movimientos_stock WHERE producto_id = $1 ORDER BY id', [p.id]);
    expect(rows.map((r) => r.stock_resultante)).toEqual([10, 7, 4, 1]);
    const suma = rows.reduce((acc, r) => acc + r.cantidad, 0);
    expect(suma).toBe(1);
  });

  it('ingresos y descuentos mezclados mantienen el stock igual a la suma de los movimientos', async () => {
    const p = await crearProducto({ stockInicial: 50 });
    await Promise.all([
      ...Array.from({ length: 5 }, () => mover(p.id, 'ingreso', 4)),
      ...Array.from({ length: 5 }, () => mover(p.id, 'ajuste', -2, 'Merma')),
    ]);
    const { rows } = await e.pool.query('SELECT COALESCE(SUM(cantidad), 0) AS suma FROM movimientos_stock WHERE producto_id = $1', [p.id]);
    expect(Number(rows[0].suma)).toBe(await stockDe(p.id));
    expect(await stockDe(p.id)).toBe(50 + 20 - 10);
  });
});

describe('alertas de stock bajo', () => {
  it('lista los productos activos en o por debajo del mínimo, los más urgentes primero', async () => {
    const sinStock = await crearProducto({ stockInicial: 0, stockMinimo: 5 });
    const enElMinimo = await crearProducto({ stockInicial: 5, stockMinimo: 5 });
    const holgado = await crearProducto({ stockInicial: 50, stockMinimo: 5 });
    const inactivo = await crearProducto({ stockInicial: 0, stockMinimo: 5 });
    await request(e.app).patch(`/api/productos/${inactivo.id}`).set(conToken(admin.token)).send({ activo: false });

    const res = await api.get(admin, '/api/stock/alertas');
    expect(res.status).toBe(200);
    const ids = res.body.datos.map((a: { id: number }) => a.id);
    expect(ids).toContain(sinStock.id);
    expect(ids).toContain(enElMinimo.id);
    expect(ids).not.toContain(holgado.id);
    expect(ids).not.toContain(inactivo.id);
    expect(res.body.total).toBe(res.body.datos.length);

    const a = res.body.datos.find((x: { id: number }) => x.id === sinStock.id);
    expect(a).toMatchObject({ stock: 0, stockMinimo: 5, faltante: 5, sinStock: true });
    expect(res.body.datos.find((x: { id: number }) => x.id === enElMinimo.id)).toMatchObject({ faltante: 0, sinStock: false });
    // Más urgente primero: el que está sin stock va antes que el que está justo en el mínimo.
    expect(ids.indexOf(sinStock.id)).toBeLessThan(ids.indexOf(enElMinimo.id));
  });

  it('sugiere cuánto reponer según lo que se vende por día (últimos 30 días) y lo ya reservado', async () => {
    const p = await crearProducto({ stockInicial: 6, stockMinimo: 6 });
    const { rows } = await e.pool.query('SELECT distribuidora_id FROM productos WHERE id = $1', [p.id]);
    // 60 cajas vendidas en el período = 2 por día; hay 6 con 2 reservadas.
    await e.pool.query("INSERT INTO movimientos_stock (distribuidora_id, producto_id, tipo, cantidad, stock_resultante, creado_en) VALUES ($1, $2, 'egreso_pedido', -60, 6, NOW() - INTERVAL '10 days')", [rows[0].distribuidora_id, p.id]);
    // Una venta de hace más de 30 días no cuenta.
    await e.pool.query("INSERT INTO movimientos_stock (distribuidora_id, producto_id, tipo, cantidad, stock_resultante, creado_en) VALUES ($1, $2, 'egreso_pedido', -500, 6, NOW() - INTERVAL '45 days')", [rows[0].distribuidora_id, p.id]);
    await e.pool.query('UPDATE productos SET stock_reservado = 2 WHERE id = $1', [p.id]);
    const sinVentas = await crearProducto({ stockInicial: 1, stockMinimo: 5 });

    const res = await api.get(admin, '/api/stock/alertas');
    const x = res.body.datos.find((d: { id: number }) => d.id === p.id);
    // Disponible 4; objetivo = 2/día × 14 = 28; conviene pedir 24 y alcanza para 2 días.
    expect(x).toMatchObject({ ventaDiaria: 2, diasDeStock: 2, sugerido: 24 });
    // Sin ventas: se repone hasta el mínimo y no hay «días de stock».
    expect(res.body.datos.find((d: { id: number }) => d.id === sinVentas.id)).toMatchObject({ ventaDiaria: 0, diasDeStock: null, sugerido: 4 });
  });

  it('un ingreso saca al producto de la lista de alertas', async () => {
    const p = await crearProducto({ stockInicial: 1, stockMinimo: 5 });
    expect((await api.get(admin, '/api/stock/alertas')).body.datos.map((a: { id: number }) => a.id)).toContain(p.id);
    await mover(p.id, 'ingreso', 20, 'Reposición');
    expect((await api.get(admin, '/api/stock/alertas')).body.datos.map((a: { id: number }) => a.id)).not.toContain(p.id);
  });
});

describe('historial de movimientos', () => {
  it('lista los movimientos más recientes primero, con producto, usuario y pedido', async () => {
    const res = await api.get(admin, '/api/stock/movimientos?limite=10');
    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveLength(10);
    const fechas = res.body.datos.map((m: { fecha: string }) => new Date(m.fecha).getTime());
    expect(fechas).toEqual([...fechas].sort((a, b) => b - a));
    expect(res.body.datos[0]).toMatchObject({ producto: { nombre: expect.any(String) }, stockResultante: expect.any(Number) });

    const conPedido = await api.get(admin, '/api/stock/movimientos?tipo=egreso_pedido&limite=5');
    expect(conPedido.body.datos.every((m: { tipo: string; cantidad: number; pedidoNumero: number }) => m.tipo === 'egreso_pedido' && m.cantidad < 0 && m.pedidoNumero > 0)).toBe(true);
  });

  it('filtra por producto, tipo, texto y rango de fechas (inclusive, hora argentina)', async () => {
    const p = await crearProducto({ nombre: 'Producto historial único' });
    await mover(p.id, 'ingreso', 5, 'Uno');
    await mover(p.id, 'ajuste', -1, 'Merma de prueba');

    const porProducto = await api.get(admin, `/api/stock/movimientos?productoId=${p.id}`);
    expect(porProducto.body.total).toBe(3);
    expect(porProducto.body.datos.map((m: { tipo: string }) => m.tipo)).toEqual(['ajuste', 'ingreso', 'ingreso']);
    expect((await api.get(admin, `/api/stock/movimientos?productoId=${p.id}&tipo=ajuste`)).body.total).toBe(1);
    expect((await api.get(admin, '/api/stock/movimientos?buscar=historial único')).body.total).toBe(3);

    const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    expect((await api.get(admin, `/api/stock/movimientos?productoId=${p.id}&desde=${hoy}&hasta=${hoy}`)).body.total).toBe(3);
    expect((await api.get(admin, `/api/stock/movimientos?productoId=${p.id}&hasta=2020-01-01`)).body.total).toBe(0);
    expect((await api.get(admin, `/api/stock/movimientos?productoId=${p.id}&desde=2999-01-01`)).body.total).toBe(0);
  });

  it('valida los filtros y pagina', async () => {
    expect((await api.get(admin, '/api/stock/movimientos?desde=2026-13-45')).status).toBe(400);
    expect((await api.get(admin, '/api/stock/movimientos?desde=ayer')).status).toBe(400);
    expect((await api.get(admin, '/api/stock/movimientos?tipo=robo')).status).toBe(400);
    const p1 = await api.get(admin, '/api/stock/movimientos?limite=5&pagina=1');
    const p2 = await api.get(admin, '/api/stock/movimientos?limite=5&pagina=2');
    const ids1 = p1.body.datos.map((m: { id: number }) => m.id);
    expect(p2.body.datos.some((m: { id: number }) => ids1.includes(m.id))).toBe(false);
  });
});

describe('movimientos de varios productos (lote)', () => {
  const lote = (cuerpo: object, s = admin) => api.post(s, '/api/stock/movimientos/lote', cuerpo);

  it('ingresa varios productos en un solo movimiento, con auditoría y orden respetado', async () => {
    const [a, b, c] = [await crearProducto(), await crearProducto(), await crearProducto()];
    const res = await lote({ tipo: 'ingreso', motivo: 'Camión del proveedor', lineas: [{ productoId: c.id, cantidad: 5 }, { productoId: a.id, cantidad: 20 }, { productoId: b.id, cantidad: 7 }] });
    expect(res.status).toBe(201);
    expect(res.body.resultados.map((r: { productoId: number; stockNuevo: number }) => [r.productoId, r.stockNuevo])).toEqual([[c.id, 15], [a.id, 30], [b.id, 17]]);
    expect(res.body.sinCambios).toEqual([]);
    expect([await stockDe(a.id), await stockDe(b.id), await stockDe(c.id)]).toEqual([30, 17, 15]);
    const { rows } = await e.pool.query("SELECT motivo FROM movimientos_stock WHERE producto_id = ANY($1::int[]) AND tipo = 'ingreso' AND cantidad IN (20, 7)", [[a.id, b.id]]);
    expect(rows.every((r) => r.motivo === 'Camión del proveedor')).toBe(true);
    const auditoria = await e.pool.query("SELECT COUNT(*) AS n FROM auditoria WHERE accion = 'stock.ingreso' AND (datos->>'lote')::int = 3");
    expect(Number(auditoria.rows[0].n)).toBe(3);
  });

  it('es atómico: si una línea falla no se guarda ninguna', async () => {
    const a = await crearProducto();
    const res = await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id, cantidad: 10 }, { productoId: 999999, cantidad: 1 }] });
    expect(res.status).toBe(404);
    expect(await stockDe(a.id)).toBe(10);
  });

  it('valida las líneas: vacío, repetidos y cantidades inválidas', async () => {
    const a = await crearProducto();
    expect((await lote({ tipo: 'ingreso', lineas: [] })).status).toBe(400);
    expect((await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id, cantidad: 1 }, { productoId: a.id, cantidad: 2 }] })).status).toBe(400);
    expect((await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id, cantidad: 0 }] })).status).toBe(400);
    expect((await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id }] })).status).toBe(400);
    expect((await lote({ tipo: 'egreso_pedido', lineas: [{ productoId: a.id, cantidad: 1 }] })).status).toBe(400);
    expect(await stockDe(a.id)).toBe(10);
  });

  it('un ajuste se hace con el stock contado: calcula la diferencia, omite lo que no cambia y exige motivo', async () => {
    const [a, b] = [await crearProducto(), await crearProducto()];
    expect((await lote({ tipo: 'ajuste', lineas: [{ productoId: a.id, stockContado: 4 }] })).status).toBe(400); // sin motivo
    const res = await lote({ tipo: 'ajuste', motivo: 'Inventario físico', lineas: [{ productoId: a.id, stockContado: 4 }, { productoId: b.id, stockContado: 10 }] });
    expect(res.status).toBe(201);
    expect(res.body.resultados).toHaveLength(1);
    expect(res.body.resultados[0]).toMatchObject({ productoId: a.id, stockAnterior: 10, stockNuevo: 4 });
    expect(res.body.sinCambios).toEqual([{ productoId: b.id, nombre: b.nombre }]);
    const { rows } = await e.pool.query("SELECT cantidad FROM movimientos_stock WHERE producto_id = $1 AND tipo = 'ajuste'", [a.id]);
    expect(rows).toEqual([{ cantidad: -6 }]);
    // Si nada cambia, se avisa con un error claro.
    const igual = await lote({ tipo: 'ajuste', motivo: 'Inventario físico', lineas: [{ productoId: b.id, stockContado: 10 }] });
    expect(igual.status).toBe(409);
    expect(igual.body.error.codigo).toBe('SIN_CAMBIOS');
  });

  it('un ajuste también puede ser una corrección: se indica cuánto sumar o restar, con signo', async () => {
    const [a, b] = [await crearProducto(), await crearProducto()];
    const res = await lote({ tipo: 'ajuste', motivo: 'Rotura en el depósito', lineas: [{ productoId: a.id, cantidad: -4 }, { productoId: b.id, cantidad: 6 }] });
    expect(res.status).toBe(201);
    expect(res.body.resultados.map((r: { productoId: number; stockNuevo: number }) => [r.productoId, r.stockNuevo])).toEqual([[a.id, 6], [b.id, 16]]);
    const { rows } = await e.pool.query("SELECT tipo, cantidad FROM movimientos_stock WHERE producto_id = $1 AND motivo = 'Rotura en el depósito'", [a.id]);
    expect(rows).toEqual([{ tipo: 'ajuste', cantidad: -4 }]);
    // No se puede restar de más, la diferencia no puede ser cero ni mezclarse con el stock contado, y exige motivo.
    expect((await lote({ tipo: 'ajuste', motivo: 'Merma', lineas: [{ productoId: a.id, cantidad: -50 }] })).status).toBe(409);
    expect((await lote({ tipo: 'ajuste', motivo: 'Merma', lineas: [{ productoId: a.id, cantidad: 0 }] })).status).toBe(400);
    expect((await lote({ tipo: 'ajuste', motivo: 'Merma', lineas: [{ productoId: a.id, cantidad: 1, stockContado: 3 }] })).status).toBe(400);
    expect((await lote({ tipo: 'ajuste', lineas: [{ productoId: a.id, cantidad: 1 }] })).status).toBe(400);
    // En un ingreso o devolución la cantidad negativa sigue prohibida.
    expect((await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id, cantidad: -2 }] })).status).toBe(400);
    expect(await stockDe(a.id)).toBe(6);
  });

  it('no deja contar menos que lo reservado y solo lo usa quien gestiona stock', async () => {
    const a = await crearProducto();
    await e.pool.query('UPDATE productos SET stock_reservado = 4 WHERE id = $1', [a.id]);
    const res = await lote({ tipo: 'ajuste', motivo: 'Inventario físico', lineas: [{ productoId: a.id, stockContado: 2 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('STOCK_RESERVADO');
    expect(await stockDe(a.id)).toBe(10);
    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    expect((await lote({ tipo: 'ingreso', lineas: [{ productoId: a.id, cantidad: 1 }] }, vendedor)).status).toBe(403);
  });
});

describe('existencias y rotación', () => {
  const ventaHace = async (productoId: number, cantidad: number, dias: number): Promise<void> => {
    const { rows } = await e.pool.query('SELECT distribuidora_id FROM productos WHERE id = $1', [productoId]);
    await e.pool.query("INSERT INTO movimientos_stock (distribuidora_id, producto_id, tipo, cantidad, stock_resultante, creado_en) VALUES ($1, $2, 'egreso_pedido', $3, 0, NOW() - make_interval(days => $4::int))", [rows[0].distribuidora_id, productoId, -cantidad, dias]);
  };
  const envejecer = (id: number) => e.pool.query("UPDATE productos SET creado_en = NOW() - INTERVAL '300 days' WHERE id = $1", [id]);
  const existencias = async (consulta = '') => (await api.get(admin, `/api/stock/existencias${consulta}`)).body;

  it('lista todos los productos con su stock, se busca por nombre y por código, y trae un resumen del catálogo', async () => {
    const p = await crearProducto({ stockInicial: 20, precio: 1210 });
    const res = await existencias(`?buscar=${encodeURIComponent(p.nombre)}`);
    expect(res.datos).toHaveLength(1);
    expect(res.datos[0]).toMatchObject({ id: p.id, stock: 20, disponible: 20, sinStock: false });
    // 20 cajas a 1.210 con IVA (21 %) = 20 × 1.000 sin IVA.
    expect(res.datos[0].valor).toBe('20000.00');
    expect((await existencias(`?buscar=${encodeURIComponent(p.codigo)}`)).datos.map((d: { id: number }) => d.id)).toEqual([p.id]);
    expect(res.resumen.productos).toBeGreaterThan(1);
    expect(Number(res.resumen.valorTotal)).toBeGreaterThanOrEqual(20000);
  });

  it('marca la baja rotación: se vende poco con mucho stock (conviene pedir menos) y lo que no se vende en 90 días', async () => {
    const lento = await crearProducto({ stockInicial: 100, stockMinimo: 5 });
    const parado = await crearProducto({ stockInicial: 40, stockMinimo: 5 });
    const normal = await crearProducto({ stockInicial: 10, stockMinimo: 5 });
    for (const x of [lento, parado, normal]) await envejecer(x.id);
    await ventaHace(lento.id, 9, 50); // 0,1 por día: 100 de stock alcanzan ~1000 días
    await ventaHace(parado.id, 30, 120); // fuera de la ventana de 90 días
    await ventaHace(normal.id, 90, 30); // 1 por día: 10 de stock alcanzan 10 días

    const res = await existencias('?estado=baja_rotacion&limite=100');
    const porId = new Map<number, { rotacion: string; diasDeCobertura: number | null }>(res.datos.map((d: { id: number; rotacion: string; diasDeCobertura: number | null }) => [d.id, d]));
    expect(porId.get(lento.id)).toMatchObject({ rotacion: 'baja', diasDeCobertura: 1000 });
    // Lo vendido y lo que alcanza se miden con la misma ventana que la rotación (antes, con 30 días, este daba «—»).
    expect(porId.get(lento.id)).toMatchObject({ vendido90: 9, ventaDiaria: 0.1, diasDeStock: 1000 });
    expect(porId.get(parado.id)).toMatchObject({ rotacion: 'sin_ventas', diasDeCobertura: null });
    expect(porId.has(normal.id)).toBe(false);

    const soloParados = await existencias('?estado=sin_ventas&limite=100');
    expect(soloParados.datos.map((d: { id: number }) => d.id)).toContain(parado.id);
    expect(soloParados.datos.map((d: { id: number }) => d.id)).not.toContain(lento.id);
    expect(res.resumen.bajaRotacion).toBeGreaterThanOrEqual(2);
    expect(Number(res.resumen.valorBajaRotacion)).toBeGreaterThanOrEqual(100 * 826.45 + 40 * 826.45 - 1);
  });

  it('un producto nuevo sin ventas no se marca como parado, y los sin stock no cuentan como baja rotación', async () => {
    const nuevo = await crearProducto({ stockInicial: 50 });
    const sinStock = await crearProducto({ stockInicial: 0 });
    await envejecer(sinStock.id);
    const baja = (await existencias('?estado=baja_rotacion&limite=100')).datos.map((d: { id: number }) => d.id);
    expect(baja).not.toContain(nuevo.id);
    expect(baja).not.toContain(sinStock.id);
    expect((await existencias(`?buscar=${encodeURIComponent(nuevo.nombre)}`)).datos[0].rotacion).toBe('nuevo');
    expect((await existencias('?estado=sin_stock&limite=100')).datos.map((d: { id: number }) => d.id)).toContain(sinStock.id);
  });

  it('se ordena por valor o por rotación, se pagina, y es solo para quien gestiona stock', async () => {
    const res = await existencias('?orden=valor&limite=5');
    const valores = res.datos.map((d: { valor: string }) => Number(d.valor));
    expect(valores).toEqual([...valores].sort((a, b) => b - a));
    expect(res.datos.length).toBeLessThanOrEqual(5);
    expect(res.total).toBeGreaterThan(5);
    const porRotacion = (await existencias('?orden=rotacion&limite=100')).datos;
    expect(porRotacion[0].diasDeCobertura).toBeNull(); // primero lo que no se vende
    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    expect((await api.get(vendedor, '/api/stock/existencias')).status).toBe(403);
  });
});
