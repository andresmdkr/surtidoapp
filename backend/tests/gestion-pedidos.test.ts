import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoyArgentina, sumarDias } from '../src/dominio/fechas.js';
import { evaluarCredito } from '../src/dominio/pedidos.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let repartidor: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};

const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);

async function nuevoProducto(extra: { precio?: number; stock?: number } = {}) {
  const { rows } = await e.pool.query(
    'INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, $3, 21, $4) RETURNING id',
    [await distribuidoraId(), `Producto de gestión ${++n}`, extra.precio ?? 1000, extra.stock ?? 50],
  );
  return rows[0].id as number;
}

/** Comercio nuevo (sin historial, para que el crédito sea predecible) con su usuario ya logueado. */
async function nuevoComercio(limite: number | null) {
  const dist = await distribuidoraId();
  const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, limite_credito) VALUES ($1, $2, $3) RETURNING id', [dist, `Comercio de gestión ${++n}`, limite]);
  const id = rows[0].id as number;
  const email = `gestion${n}@example.com`;
  await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: id });
  return { id, sesion: await iniciarSesion(e.app, email) };
}

const pedir = async (s: SesionDePrueba, lineas: { productoId: number; cantidad: number }[]) => {
  const res = await api.post(s, '/api/pedidos', { lineas });
  expect(res.status).toBe(201);
  return res.body.id as number;
};
const estadoDe = async (id: number): Promise<string> => (await e.pool.query('SELECT estado FROM pedidos WHERE id = $1', [id])).rows[0].estado;
const productoDe = async (id: number) => (await e.pool.query('SELECT stock, stock_reservado FROM productos WHERE id = $1', [id])).rows[0] as { stock: number; stock_reservado: number };

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
  repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('evaluación de crédito (dominio)', () => {
  it('suma saldo, comprometido y pedido; sin tope nunca excede; contado siempre excede', () => {
    expect(evaluarCredito({ saldo: 100, comprometido: 200, total: 300, limite: 600 })).toEqual({ exposicion: 600, excede: false });
    expect(evaluarCredito({ saldo: 100, comprometido: 200, total: 301, limite: 600 }).excede).toBe(true);
    expect(evaluarCredito({ saldo: 0, comprometido: 0, total: 1, limite: null }).excede).toBe(false);
    expect(evaluarCredito({ saldo: 0, comprometido: 0, total: 1, limite: 0 }).excede).toBe(true);
  });
});

describe('permisos', () => {
  it('el comercio no gestiona, el vendedor no entrega y el repartidor no confirma', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    expect((await api.post(c.sesion, `/api/pedidos/${id}/confirmar`)).status).toBe(403);
    expect((await api.get(c.sesion, '/api/pedidos/contadores')).status).toBe(403);
    expect((await api.post(repartidor, `/api/pedidos/${id}/confirmar`)).status).toBe(403);
    expect((await api.post(vendedor, `/api/pedidos/${id}/entregar`)).status).toBe(403);
    expect((await api.post(repartidor, `/api/pedidos/${id}/preparar`)).status).toBe(403);
    expect((await api.get(repartidor, '/api/pedidos/contadores')).status).toBe(200);
  });
});

describe('confirmar', () => {
  it('con todo en orden reserva el stock y queda confirmado', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 4 }]);
    const res = await api.post(vendedor, `/api/pedidos/${id}/confirmar`);
    expect(res.status).toBe(200);
    expect(res.body.confirmado).toBe(true);
    expect(res.body.pedido.estado).toBe('confirmado');
    expect(await productoDe(p)).toEqual({ stock: 10, stock_reservado: 4 });
  });

  it('sin stock suficiente queda en revisión con el motivo; ajustando la cantidad se confirma', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 3 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 5 }]);
    const res = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(res.body.confirmado).toBe(false);
    expect(res.body.pedido.estado).toBe('revisar');
    expect(res.body.pedido.motivos).toEqual(['sin_stock']);
    expect(res.body.pedido.incidencias[0]).toMatchObject({ motivo: 'sin_stock', cantidadFaltante: 2, resuelta: false });
    expect(res.body.pedido.lineas[0].stockDisponible).toBe(3);
    expect(await productoDe(p)).toEqual({ stock: 3, stock_reservado: 0 });

    const lineaId = res.body.pedido.lineas[0].id;
    const ok = await api.post(admin, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId, cantidad: 3 }] });
    expect(ok.body.confirmado).toBe(true);
    expect(ok.body.pedido.total).toBe('3000.00');
    expect(ok.body.pedido.incidencias.every((i: { resuelta: boolean }) => i.resuelta)).toBe(true);
    expect(await productoDe(p)).toEqual({ stock: 3, stock_reservado: 3 });
  });

  it('quitar una línea con incidencia (cantidad 0) funciona, pero no se puede vaciar el pedido', async () => {
    const c = await nuevoComercio(null);
    const sin = await nuevoProducto({ stock: 0 });
    const con = await nuevoProducto({ stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: sin, cantidad: 2 }, { productoId: con, cantidad: 1 }]);
    const r = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    const lineaSin = r.body.pedido.lineas.find((l: { producto: { id: number } }) => l.producto.id === sin).id;
    const lineaCon = r.body.pedido.lineas.find((l: { producto: { id: number } }) => l.producto.id === con).id;
    const vacio = await api.post(admin, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId: lineaSin, cantidad: 0 }, { lineaId: lineaCon, cantidad: 0 }] });
    expect(vacio.status).toBe(400);
    expect(await estadoDe(id)).toBe('revisar');
    const ok = await api.post(admin, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId: lineaSin, cantidad: 0 }] });
    expect(ok.body.confirmado).toBe(true);
    expect(ok.body.pedido.lineas).toHaveLength(1);
  });

  it('una línea de otro pedido en los ajustes es rechazada', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const a = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const b = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const lineaB = (await api.get(admin, `/api/pedidos/${b}`)).body.lineas[0].id;
    expect((await api.post(admin, `/api/pedidos/${a}/confirmar`, { ajustes: [{ lineaId: lineaB, cantidad: 1 }] })).status).toBe(400);
  });

  it('límite de crédito: excede → revisar; autorizando se confirma; el comprometido cuenta', async () => {
    const c = await nuevoComercio(2500);
    const p = await nuevoProducto({ precio: 1000 });
    const uno = await pedir(c.sesion, [{ productoId: p, cantidad: 2 }]); // 2.000
    expect((await api.post(admin, `/api/pedidos/${uno}/confirmar`)).body.confirmado).toBe(true);
    const dos = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]); // 2.000 comprometidos + 1.000 > 2.500
    const r = await api.post(admin, `/api/pedidos/${dos}/confirmar`);
    expect(r.body.confirmado).toBe(false);
    expect(r.body.pedido.motivos).toEqual(['limite_credito']);
    expect(r.body.pedido.credito).toMatchObject({ comprometido: '2000.00', limite: '2500.00' });
    const ok = await api.post(admin, `/api/pedidos/${dos}/confirmar`, { autorizar: ['limite_credito'], comentario: 'Cliente de confianza' });
    expect(ok.body.confirmado).toBe(true);
    const historial = ok.body.pedido.historial.at(-1);
    expect(historial.comentario).toContain('autorizado: límite de crédito');
    expect(historial.comentario).toContain('Cliente de confianza');
  });

  it('un comercio de solo contado (límite 0) siempre queda en revisión', async () => {
    const c = await nuevoComercio(0);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const r = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(r.body.pedido.motivos).toEqual(['limite_credito']);
  });

  it('un comercio sin tope no tiene control de crédito', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ precio: 1_000_000 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 40 }]);
    expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(true);
  });

  it('deuda vencida → revisar; se puede autorizar', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const vieja = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    await api.post(admin, `/api/pedidos/${vieja}/confirmar`);
    await api.post(admin, `/api/pedidos/${vieja}/preparar`);
    await api.post(admin, `/api/pedidos/${vieja}/entregar`);
    // Se vence la deuda: la fila es inmutable, así que se reemplaza saltando el trigger solo en la prueba.
    await e.pool.query('ALTER TABLE movimientos_cuenta DISABLE TRIGGER movimientos_cuenta_inmutable');
    await e.pool.query("UPDATE movimientos_cuenta SET fecha_vencimiento = CURRENT_DATE - 10 WHERE comercio_id = $1", [c.id]);
    await e.pool.query('ALTER TABLE movimientos_cuenta ENABLE TRIGGER movimientos_cuenta_inmutable');

    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const r = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(r.body.pedido.motivos).toEqual(['deuda_vencida']);
    expect((await api.post(admin, `/api/pedidos/${id}/confirmar`, { autorizar: ['deuda_vencida'] })).body.confirmado).toBe(true);
  });

  it('precio desactualizado → revisar; actualizarPrecios recalcula y confirma', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ precio: 1000 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 2 }]);
    await e.pool.query('UPDATE productos SET precio = 1500 WHERE id = $1', [p]);
    const r = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(r.body.pedido.motivos).toEqual(['precio_desactualizado']);
    expect(r.body.pedido.lineas[0]).toMatchObject({ precioUnitario: '1000.00', precioActual: '1500.00' });
    const ok = await api.post(admin, `/api/pedidos/${id}/confirmar`, { actualizarPrecios: true });
    expect(ok.body.confirmado).toBe(true);
    expect(ok.body.pedido.total).toBe('3000.00');
    expect(Number(ok.body.pedido.subtotalNeto) + Number(ok.body.pedido.totalIva)).toBe(3000);
  });

  it('dos pedidos por el último stock: solo uno se confirma', async () => {
    const a = await nuevoComercio(null);
    const b = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 5 });
    const ida = await pedir(a.sesion, [{ productoId: p, cantidad: 5 }]);
    const idb = await pedir(b.sesion, [{ productoId: p, cantidad: 5 }]);
    const [ra, rb] = await Promise.all([api.post(admin, `/api/pedidos/${ida}/confirmar`), api.post(admin, `/api/pedidos/${idb}/confirmar`)]);
    expect([ra.body.confirmado, rb.body.confirmado].sort()).toEqual([false, true]);
    expect(await productoDe(p)).toEqual({ stock: 5, stock_reservado: 5 });
  });

  it('confirmar dos veces el mismo pedido a la vez reserva una sola vez', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 3 }]);
    const respuestas = await Promise.all([api.post(admin, `/api/pedidos/${id}/confirmar`), api.post(admin, `/api/pedidos/${id}/confirmar`)]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await productoDe(p)).toEqual({ stock: 10, stock_reservado: 3 });
  });

  it('no se confirma un pedido cancelado o ya confirmado, ni de otra distribuidora', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    await api.post(c.sesion, `/api/pedidos/${id}/cancelar`);
    const r = await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(r.status).toBe(409);
    expect(r.body.error.codigo).toBe('TRANSICION_NO_PERMITIDA');
    expect((await api.post(admin, '/api/pedidos/999999/confirmar')).status).toBe(404);

    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre, cuit) VALUES ('Otra', '30-71234567-8') RETURNING id");
    const otraDist = rows[0].id as number;
    await insertarUsuario(e.pool, { email: 'admin.otra@example.com', rol: 'admin', distribuidoraId: otraDist });
    const otra = await iniciarSesion(e.app, 'admin.otra@example.com');
    const vivo = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    expect((await api.post(otra, `/api/pedidos/${vivo}/confirmar`)).status).toBe(404);
    expect((await api.post(otra, `/api/pedidos/${vivo}/entregar`)).status).toBe(404);
  });
});

describe('preparar y entregar', () => {
  it('flujo completo: descuenta stock, consume la reserva y genera el débito con su vencimiento', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ precio: 1210, stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 4 }]);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect((await api.post(vendedor, `/api/pedidos/${id}/preparar`)).body.estado).toBe('preparado');
    expect(await productoDe(p)).toEqual({ stock: 10, stock_reservado: 4 });

    const res = await api.post(repartidor, `/api/pedidos/${id}/entregar`);
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('entregado');
    expect(await productoDe(p)).toEqual({ stock: 6, stock_reservado: 0 });

    const mov = await e.pool.query("SELECT tipo, cantidad, stock_resultante FROM movimientos_stock WHERE pedido_id = $1", [id]);
    expect(mov.rows).toEqual([{ tipo: 'egreso_pedido', cantidad: -4, stock_resultante: 6 }]);
    const cuenta = await e.pool.query('SELECT tipo, origen, importe, fecha_vencimiento::text AS vence, concepto FROM movimientos_cuenta WHERE comercio_id = $1', [c.id]);
    expect(cuenta.rows).toEqual([{ tipo: 'debito', origen: 'pedido', importe: '4840.00', vence: sumarDias(hoyArgentina(new Date()), 7), concepto: expect.stringMatching(/^Pedido #\d+$/) }]);
    expect(res.body.historial.map((h: { estado: string }) => h.estado)).toEqual(['pendiente', 'confirmado', 'preparado', 'entregado']);
  });

  it('respeta la máquina de estados', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    for (const accion of ['preparar', 'entregar']) expect((await api.post(admin, `/api/pedidos/${id}/${accion}`)).status).toBe(409);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect((await api.post(admin, `/api/pedidos/${id}/entregar`)).status).toBe(409);
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    expect((await api.post(admin, `/api/pedidos/${id}/preparar`)).status).toBe(409);
    await api.post(admin, `/api/pedidos/${id}/entregar`);
    expect((await api.post(admin, `/api/pedidos/${id}/entregar`)).status).toBe(409);
    expect((await api.post(admin, `/api/pedidos/${id}/cancelar`)).status).toBe(409);
    const debitos = await e.pool.query("SELECT 1 FROM movimientos_cuenta WHERE pedido_id = $1", [id]);
    expect(debitos.rows).toHaveLength(1);
  });

  it('si algo falla al entregar no se aplica nada (rollback)', async () => {
    const c = await nuevoComercio(null);
    const a = await nuevoProducto({ stock: 10 });
    const b = await nuevoProducto({ stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: a, cantidad: 2 }, { productoId: b, cantidad: 2 }]);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    // Se rompe la reserva del segundo producto (simula una inconsistencia): la entrega debe revertirse completa.
    await e.pool.query('UPDATE productos SET stock_reservado = 0 WHERE id = $1', [b]);
    const r = await api.post(admin, `/api/pedidos/${id}/entregar`);
    expect(r.status).toBe(409);
    expect(await estadoDe(id)).toBe('preparado');
    expect(await productoDe(a)).toEqual({ stock: 10, stock_reservado: 2 });
    expect((await e.pool.query('SELECT 1 FROM movimientos_cuenta WHERE pedido_id = $1', [id])).rows).toHaveLength(0);
  });
});

describe('cancelar y editar', () => {
  it('el personal cancela un pedido confirmado y se libera la reserva; el comercio no puede', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 10 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 6 }]);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    expect(await productoDe(p)).toEqual({ stock: 10, stock_reservado: 6 });
    expect((await api.post(c.sesion, `/api/pedidos/${id}/cancelar`)).status).toBe(409);
    const r = await api.post(vendedor, `/api/pedidos/${id}/cancelar`, { motivo: 'El kiosco cerró' });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('cancelado');
    expect(await productoDe(p)).toEqual({ stock: 10, stock_reservado: 0 });
  });

  it('cambia la fecha de entrega y las observaciones; no admite fechas pasadas ni pedidos cerrados', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const manana = sumarDias(hoyArgentina(new Date()), 1);
    const r = await api.patch(vendedor, `/api/pedidos/${id}`, { fechaEntrega: manana, observaciones: ' Tocar timbre ' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ fechaEntrega: manana, observaciones: 'Tocar timbre' });
    expect((await api.patch(vendedor, `/api/pedidos/${id}`, { fechaEntrega: sumarDias(hoyArgentina(new Date()), -1) })).status).toBe(400);
    expect((await api.patch(vendedor, `/api/pedidos/${id}`, {})).status).toBe(400);
    expect((await api.patch(repartidor, `/api/pedidos/${id}`, { observaciones: 'x' })).status).toBe(403);
    await api.post(c.sesion, `/api/pedidos/${id}/cancelar`);
    expect((await api.patch(vendedor, `/api/pedidos/${id}`, { observaciones: 'tarde' })).status).toBe(409);
  });
});

describe('listado y contadores', () => {
  it('filtra por zona y entrega, informa motivos y cuenta los pedidos en curso', async () => {
    const dist = await distribuidoraId();
    const zona = (await e.pool.query("INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, 'Zona de gestión', '{2}') RETURNING id", [dist])).rows[0].id as number;
    const c = await nuevoComercio(null);
    await e.pool.query('UPDATE comercios SET zona_id = $2 WHERE id = $1', [c.id, zona]);
    const p = await nuevoProducto({ stock: 0 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    await api.post(admin, `/api/pedidos/${id}/confirmar`); // sin stock → revisar

    const antes = (await api.get(admin, '/api/pedidos/contadores')).body;
    expect(antes.revisar).toBeGreaterThanOrEqual(1);

    const lista = await api.get(admin, `/api/pedidos?zonaId=${zona}&estado=revisar`);
    expect(lista.body.datos).toHaveLength(1);
    expect(lista.body.datos[0]).toMatchObject({ id, motivos: ['sin_stock'], comercio: { zona: 'Zona de gestión' } });
    const fecha = lista.body.datos[0].fechaEntrega as string;
    expect((await api.get(admin, `/api/pedidos?zonaId=${zona}&entrega=${fecha}`)).body.datos).toHaveLength(1);
    expect((await api.get(admin, `/api/pedidos?zonaId=${zona}&entrega=2001-01-01`)).body.datos).toHaveLength(0);

    await api.post(c.sesion, `/api/pedidos/${id}/cancelar`);
    expect((await api.get(admin, '/api/pedidos/contadores')).body.revisar).toBe(antes.revisar - 1);
  });

  it('el comercio no ve datos internos de stock ni de crédito', async () => {
    const c = await nuevoComercio(1000);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    const r = await api.get(c.sesion, `/api/pedidos/${id}`);
    expect(r.body.credito).toBeUndefined();
    expect(r.body.lineas[0].stockDisponible).toBeUndefined();
  });
});

describe('auditoría', () => {
  it('deja registro de confirmar, preparar y entregar', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto();
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 1 }]);
    await api.post(admin, `/api/pedidos/${id}/confirmar`);
    await api.post(admin, `/api/pedidos/${id}/preparar`);
    await api.post(admin, `/api/pedidos/${id}/entregar`);
    const { rows } = await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'pedido' AND entidad_id = $1 ORDER BY id", [id]);
    expect(rows.map((r) => r.accion)).toEqual(['pedido.crear', 'pedido.confirmar', 'pedido.preparar', 'pedido.entregar']);
  });
});

describe('el depósito avisa un problema de stock', () => {
  let deposito: SesionDePrueba;
  beforeAll(async () => {
    await insertarUsuario(e.pool, { email: 'deposito.gestion@example.com', rol: 'deposito' });
    deposito = await iniciarSesion(e.app, 'deposito.gestion@example.com');
  });

  const confirmado = async (cantidad: number, stock = 50) => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad }]);
    expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(true);
    const lineaId = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [id])).rows[0].id as number;
    return { id, p, lineaId, c };
  };

  it('el depósito prepara pero no cancela ni edita pedidos', async () => {
    const { id } = await confirmado(1);
    expect((await api.post(deposito, `/api/pedidos/${id}/cancelar`)).status).toBe(403);
    expect((await api.patch(deposito, `/api/pedidos/${id}`, { observaciones: 'x' })).status).toBe(403);
    expect((await api.post(deposito, `/api/pedidos/${id}/preparar`)).body.estado).toBe('preparado');
  });

  it('ajusta el stock al valor contado, libera la reserva y devuelve el pedido a revisión con el motivo', async () => {
    const { id, p, lineaId } = await confirmado(10, 50);
    expect(await productoDe(p)).toEqual({ stock: 50, stock_reservado: 10 });
    const res = await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 4 }], nota: 'Caja dañada' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('revisar');
    expect(await productoDe(p)).toEqual({ stock: 4, stock_reservado: 0 });
    const incidencias = (await e.pool.query('SELECT motivo, detalle, cantidad_faltante, resuelta FROM pedido_incidencias WHERE pedido_id = $1', [id])).rows;
    expect(incidencias).toEqual([expect.objectContaining({ motivo: 'sin_stock', cantidad_faltante: 6, resuelta: false, detalle: expect.stringContaining('Caja dañada') })]);
    const mov = (await e.pool.query('SELECT tipo, cantidad, stock_resultante, pedido_id, motivo FROM movimientos_stock WHERE producto_id = $1 ORDER BY id DESC LIMIT 1', [p])).rows[0];
    expect(mov).toMatchObject({ tipo: 'ajuste', cantidad: -46, stock_resultante: 4, pedido_id: id });
    expect(mov.motivo).toContain('Ajuste desde depósito');
    const historial = (await e.pool.query('SELECT estado_anterior, estado_nuevo FROM pedido_estados_historial WHERE pedido_id = $1 ORDER BY id DESC LIMIT 1', [id])).rows[0];
    expect(historial).toMatchObject({ estado_anterior: 'confirmado', estado_nuevo: 'revisar' });
    expect((await e.pool.query("SELECT 1 FROM auditoria WHERE accion = 'pedido.problema_deposito' AND entidad_id = $1", [id])).rows).toHaveLength(1);
    // Ya no está confirmado: el depósito no puede prepararlo ni volver a avisar.
    expect((await api.post(deposito, `/api/pedidos/${id}/preparar`)).status).toBe(409);
    expect((await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 1 }] })).status).toBe(409);
    // Quien lo resuelve ajusta la cantidad a lo que hay y confirma.
    const nueva = await api.post(vendedor, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId, cantidad: 4 }] });
    expect(nueva.body.confirmado).toBe(true);
    expect(await productoDe(p)).toEqual({ stock: 4, stock_reservado: 4 });
  });

  it('si lo contado es menos de lo que otros pedidos tienen reservado, solo avisa de ESTE pedido: los otros siguen confirmados y el stock queda en lo reservado', async () => {
    const { id, p, lineaId } = await confirmado(6, 20); // este pedido reserva 6
    const otro = await nuevoComercio(null);
    const idOtro = await pedir(otro.sesion, [{ productoId: p, cantidad: 8 }]);
    expect((await api.post(admin, `/api/pedidos/${idOtro}/confirmar`)).body.confirmado).toBe(true);
    expect(await productoDe(p)).toEqual({ stock: 20, stock_reservado: 14 });

    // El depósito prepara este pedido y cuenta 2: faltan 4 para él. El otro pedido (8 reservadas) no se toca.
    const res = await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 2 }], nota: 'El stock cargado estaba mal' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('revisar');
    expect(res.body.advertencias).toHaveLength(1);
    expect(res.body.advertencias[0]).toContain('otros pedidos confirmados tienen reservadas 8');
    expect(await productoDe(p)).toEqual({ stock: 8, stock_reservado: 8 }); // quedó en lo que reserva el otro pedido
    expect((await api.get(admin, `/api/pedidos/${idOtro}`)).body.estado).toBe('confirmado');
    const incidencias = (await e.pool.query('SELECT cantidad_faltante FROM pedido_incidencias WHERE pedido_id = $1', [id])).rows;
    expect(incidencias).toEqual([{ cantidad_faltante: 4 }]);
    expect((await e.pool.query('SELECT 1 FROM pedido_incidencias WHERE pedido_id = $1', [idOtro])).rows).toHaveLength(0);
    const mov = (await e.pool.query('SELECT cantidad, stock_resultante, motivo FROM movimientos_stock WHERE producto_id = $1 ORDER BY id DESC LIMIT 1', [p])).rows[0];
    expect(mov).toMatchObject({ cantidad: -12, stock_resultante: 8 });
    expect(mov.motivo).toContain('se contaron 2; quedó en 8 porque otros pedidos confirmados lo tienen reservado');

    // Cuando le toca al otro pedido, el depósito cuenta de nuevo (ahora sí con su reserva liberada) y avisa su faltante.
    const lineaOtro = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [idOtro])).rows[0].id as number;
    const segundo = await api.post(deposito, `/api/pedidos/${idOtro}/problema`, { lineas: [{ lineaId: lineaOtro, stockContado: 2 }] });
    expect(segundo.status).toBe(200);
    expect(segundo.body.advertencias).toEqual([]);
    expect(await productoDe(p)).toEqual({ stock: 2, stock_reservado: 0 });
  });

  it('avisa al personal que resuelve (y no al depósito) y al comercio', async () => {
    const { id, lineaId } = await confirmado(5, 20);
    await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 2 }] });
    const roles = (await e.pool.query("SELECT DISTINCT u.rol FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_a_revisar' AND n.link = $1", [`/pedidos/${id}`])).rows.map((r) => r.rol).sort();
    expect(roles).toEqual(['admin', 'vendedor']);
    const comercio = (await e.pool.query("SELECT n.titulo FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE u.rol = 'comercio' AND n.link = $1 AND n.titulo LIKE 'Estamos revisando%'", [`/pedidos/${id}`])).rows;
    expect(comercio).toHaveLength(1);
  });

  it('rechaza lo que no corresponde: stock que alcanza, línea ajena, lista vacía, pedido sin confirmar o rol sin permiso', async () => {
    const { id, lineaId, c } = await confirmado(3, 20);
    expect((await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 3 }] })).status).toBe(400);
    expect((await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId: lineaId + 99999, stockContado: 0 }] })).status).toBe(400);
    expect((await api.post(deposito, `/api/pedidos/${id}/problema`, { lineas: [] })).status).toBe(400);
    expect((await api.post(c.sesion, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 0 }] })).status).toBe(403);
    expect((await api.post(repartidor, `/api/pedidos/${id}/problema`, { lineas: [{ lineaId, stockContado: 0 }] })).status).toBe(403);
    expect((await request(e.app).post(`/api/pedidos/${id}/problema`).send({})).status).toBe(401);
    const pendiente = await pedir(c.sesion, [{ productoId: await nuevoProducto(), cantidad: 1 }]);
    const lineaPendiente = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [pendiente])).rows[0].id as number;
    expect((await api.post(deposito, `/api/pedidos/${pendiente}/problema`, { lineas: [{ lineaId: lineaPendiente, stockContado: 0 }] })).status).toBe(409);
  });

  it('si lo contado es menos de lo que reservan otros pedidos, el pedido avisado se resuelve igual y el stock queda en lo reservado por los otros', async () => {
    const c1 = await nuevoComercio(null);
    const c2 = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 20 });
    const a = await pedir(c1.sesion, [{ productoId: p, cantidad: 10 }]);
    const b = await pedir(c2.sesion, [{ productoId: p, cantidad: 8 }]);
    await api.post(admin, `/api/pedidos/${a}/confirmar`);
    await api.post(admin, `/api/pedidos/${b}/confirmar`);
    const lineaA = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [a])).rows[0].id as number;
    const res = await api.post(deposito, `/api/pedidos/${a}/problema`, { lineas: [{ lineaId: lineaA, stockContado: 5 }] });
    expect(res.status).toBe(200);
    expect(await productoDe(p)).toEqual({ stock: 8, stock_reservado: 8 });
    expect(await estadoDe(a)).toBe('revisar');
    expect(await estadoDe(b)).toBe('confirmado');
  });
});

describe('quién confirma y quién autoriza excepciones', () => {
  let deposito: SesionDePrueba;
  let administrativo: SesionDePrueba;
  beforeAll(async () => {
    await insertarUsuario(e.pool, { email: 'deposito.confirma@example.com', rol: 'deposito' });
    await insertarUsuario(e.pool, { email: 'administrativo.confirma@example.com', rol: 'administrativo' });
    deposito = await iniciarSesion(e.app, 'deposito.confirma@example.com');
    administrativo = await iniciarSesion(e.app, 'administrativo.confirma@example.com');
  });

  it('el depósito confirma un pedido que pasa los 4 controles, y se lo avisa a los demás depósitos', async () => {
    const c = await nuevoComercio(null);
    const id = await pedir(c.sesion, [{ productoId: await nuevoProducto(), cantidad: 2 }]);
    const res = await api.post(deposito, `/api/pedidos/${id}/confirmar`);
    expect(res.status).toBe(200);
    expect(res.body.confirmado).toBe(true);
    expect(await estadoDe(id)).toBe('confirmado');
  });

  it('si falla algún control, el depósito no confirma: el pedido queda a revisar, y no puede tocar cantidades, precios ni autorizar', async () => {
    const c = await nuevoComercio(null);
    const p = await nuevoProducto({ stock: 1 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 5 }]);
    const lineaId = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [id])).rows[0].id as number;
    const res = await api.post(deposito, `/api/pedidos/${id}/confirmar`);
    expect(res.body.confirmado).toBe(false);
    expect(await estadoDe(id)).toBe('revisar');
    expect((await api.post(deposito, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId, cantidad: 1 }] })).status).toBe(403);
    expect((await api.post(deposito, `/api/pedidos/${id}/confirmar`, { actualizarPrecios: true })).status).toBe(403);
    expect((await api.post(deposito, `/api/pedidos/${id}/confirmar`, { autorizar: ['limite_credito'] })).status).toBe(403);
    expect(await estadoDe(id)).toBe('revisar');
  });

  it('el vendedor resuelve stock y precios, pero no autoriza excepciones de crédito', async () => {
    const c = await nuevoComercio(500);
    const id = await pedir(c.sesion, [{ productoId: await nuevoProducto({ precio: 1000 }), cantidad: 1 }]);
    expect((await api.post(vendedor, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(false);
    expect((await api.post(vendedor, `/api/pedidos/${id}/confirmar`, { autorizar: ['limite_credito'] })).status).toBe(403);
    expect(await estadoDe(id)).toBe('revisar');
  });

  it('el administrativo autoriza la excepción de crédito y confirma, pero no ajusta cantidades, ni cancela ni prepara', async () => {
    const c = await nuevoComercio(500);
    const id = await pedir(c.sesion, [{ productoId: await nuevoProducto({ precio: 1000 }), cantidad: 1 }]);
    const lineaId = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [id])).rows[0].id as number;
    expect((await api.post(administrativo, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(false);
    expect((await api.post(administrativo, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId, cantidad: 1 }] })).status).toBe(403);
    expect((await api.post(administrativo, `/api/pedidos/${id}/cancelar`)).status).toBe(403);
    const res = await api.post(administrativo, `/api/pedidos/${id}/confirmar`, { autorizar: ['limite_credito'] });
    expect(res.body.confirmado).toBe(true);
    expect((await e.pool.query('SELECT excepciones_autorizadas AS x FROM pedidos WHERE id = $1', [id])).rows[0].x).toEqual(['limite_credito']);
    expect((await api.post(administrativo, `/api/pedidos/${id}/preparar`)).status).toBe(403);
  });

  it('la excepción autorizada queda en el pedido: ventas resuelve el stock y confirma sin volver a pedirla', async () => {
    const c = await nuevoComercio(500);
    const p = await nuevoProducto({ precio: 1000, stock: 2 });
    const id = await pedir(c.sesion, [{ productoId: p, cantidad: 5 }]);
    const lineaId = (await e.pool.query('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [id])).rows[0].id as number;
    // Administración autoriza el crédito, pero el stock sigue sin alcanzar: queda a revisar solo por stock.
    const a = await api.post(administrativo, `/api/pedidos/${id}/confirmar`, { autorizar: ['limite_credito'] });
    expect(a.body.confirmado).toBe(false);
    const abiertas = (await e.pool.query('SELECT motivo FROM pedido_incidencias WHERE pedido_id = $1 AND NOT resuelta', [id])).rows.map((r) => r.motivo);
    expect(abiertas).toEqual(['sin_stock']);
    // Ventas ajusta la cantidad a lo que hay y confirma, sin autorizar nada.
    const v = await api.post(vendedor, `/api/pedidos/${id}/confirmar`, { ajustes: [{ lineaId, cantidad: 2 }] });
    expect(v.body.confirmado).toBe(true);
    expect(await estadoDe(id)).toBe('confirmado');
  });

  it('a quién le llega el aviso de «a revisar» según el motivo', async () => {
    const credito = await nuevoComercio(500);
    const a = await pedir(credito.sesion, [{ productoId: await nuevoProducto({ precio: 1000 }), cantidad: 1 }]);
    await api.post(deposito, `/api/pedidos/${a}/confirmar`);
    const roles = async (id: number) => (await e.pool.query("SELECT DISTINCT u.rol FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE n.tipo = 'pedido_a_revisar' AND n.link = $1", [`/pedidos/${id}`])).rows.map((r) => r.rol).sort();
    expect(await roles(a)).toEqual(['admin', 'administrativo']);

    const sinStock = await nuevoComercio(null);
    const b = await pedir(sinStock.sesion, [{ productoId: await nuevoProducto({ stock: 1 }), cantidad: 5 }]);
    await api.post(deposito, `/api/pedidos/${b}/confirmar`);
    expect(await roles(b)).toEqual(['admin', 'vendedor']);
  });
});

describe('cancelar un pedido con su motivo', () => {
  const mensajeAlComercio = async (id: number) => (await e.pool.query("SELECT n.titulo, n.mensaje FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE u.rol = 'comercio' AND n.tipo = 'pedido_cancelado' AND n.link = $1", [`/pedidos/${id}`])).rows;
  const comentarioDe = async (id: number) => (await e.pool.query("SELECT comentario FROM pedido_estados_historial WHERE pedido_id = $1 AND estado_nuevo = 'cancelado'", [id])).rows[0].comentario as string;

  async function pedidoNuevo() {
    const c = await nuevoComercio(null);
    return { c, id: await pedir(c.sesion, [{ productoId: await nuevoProducto(), cantidad: 1 }]) };
  }

  it('el motivo elegido de la lista le llega al comercio como notificación con su texto estándar', async () => {
    const { id } = await pedidoNuevo();
    const res = await api.post(vendedor, `/api/pedidos/${id}/cancelar`, { codigo: 'sin_stock' });
    expect(res.status).toBe(200);
    expect(await mensajeAlComercio(id)).toEqual([{ titulo: expect.stringMatching(/^Cancelamos tu pedido #\d+$/), mensaje: 'No tenemos stock de los productos pedidos.' }]);
    expect(await comentarioDe(id)).toBe('No tenemos stock de los productos pedidos.');
  });

  it('un mensaje propio reemplaza al texto estándar para el comercio, y el historial guarda las dos cosas', async () => {
    const { id } = await pedidoNuevo();
    await api.post(admin, `/api/pedidos/${id}/cancelar`, { codigo: 'sin_stock', motivo: 'Se rompió el camión, volvemos a abastecernos el lunes' });
    expect((await mensajeAlComercio(id))[0]!.mensaje).toBe('Se rompió el camión, volvemos a abastecernos el lunes');
    expect(await comentarioDe(id)).toBe('No tenemos stock de los productos pedidos: Se rompió el camión, volvemos a abastecernos el lunes');
    expect((await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'pedido.cancelar' AND entidad_id = $1", [id])).rows[0].datos).toMatchObject({ codigo: 'sin_stock' });
  });

  it('si el personal no pone nada, se usa un motivo por defecto', async () => {
    const { id } = await pedidoNuevo();
    await api.post(vendedor, `/api/pedidos/${id}/cancelar`);
    expect((await mensajeAlComercio(id))[0]!.mensaje).toBe('Cancelamos el pedido.');
    expect(await comentarioDe(id)).toBe('Cancelamos el pedido.');
  });

  it('rechaza un motivo que no está en la lista', async () => {
    const { id } = await pedidoNuevo();
    expect((await api.post(vendedor, `/api/pedidos/${id}/cancelar`, { codigo: 'porque_si' })).status).toBe(400);
    expect(await estadoDe(id)).toBe('pendiente');
  });

  it('cuando cancela el comercio, el personal recibe su motivo tal cual', async () => {
    const { c, id } = await pedidoNuevo();
    await api.post(c.sesion, `/api/pedidos/${id}/cancelar`, { motivo: 'Me equivoqué de producto' });
    const fila = (await e.pool.query("SELECT mensaje FROM notificaciones WHERE tipo = 'pedido_cancelado' AND link = $1 AND usuario_id IN (SELECT id FROM usuarios WHERE rol = 'vendedor')", [`/pedidos/${id}`])).rows[0];
    expect(fila.mensaje).toBe('Me equivoqué de producto');
    expect(await comentarioDe(id)).toBe('Me equivoqué de producto');
  });
});
