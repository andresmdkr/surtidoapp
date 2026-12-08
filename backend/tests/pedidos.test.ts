import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { proximaFechaDeEntrega } from '../src/dominio/entregas.js';
import { hoyArgentina } from '../src/dominio/fechas.js';
import { calcularTotales, puedeCancelar } from '../src/dominio/pedidos.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let pepe: SesionDePrueba; // Kiosco Don Pepe (zona Capital · Centro: lunes, miércoles y viernes)
let esquina: SesionDePrueba; // Kiosco La Esquina
let vendedor: SesionDePrueba;
let repartidor: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
};

/** Crea un producto de prueba directamente en la base y devuelve su id y precio. */
async function nuevoProducto(extra: { precio?: number; alicuota?: number; stock?: number; activo?: boolean; distribuidoraId?: number } = {}) {
  const distribuidoraId = extra.distribuidoraId ?? Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);
  const { rows } = await e.pool.query(
    'INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock, activo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, nombre',
    [distribuidoraId, `Producto de pedido ${++n}`, extra.precio ?? 1210, extra.alicuota ?? 21, extra.stock ?? 100, extra.activo ?? true],
  );
  return { id: rows[0].id as number, nombre: rows[0].nombre as string, precio: (extra.precio ?? 1210).toFixed(2) };
}
const comercioId = async (nombre: string): Promise<number> => Number((await e.pool.query('SELECT id FROM comercios WHERE nombre = $1', [nombre])).rows[0].id);
const pedir = (s: SesionDePrueba, lineas: { productoId: number; cantidad: number; precioEsperado?: string }[], extra: Record<string, unknown> = {}) =>
  api.post(s, '/api/pedidos', { lineas, ...extra });

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  pepe = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
  esquina = await iniciarSesion(e.app, 'kiosco.la.esquina@example.com');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
  repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('cálculo de totales (dominio)', () => {
  it('neto + IVA da exactamente el total, con distintas alícuotas', () => {
    const t = calcularTotales([
      { precioCent: 121000, cantidad: 3, alicuotaIva: 21 },
      { precioCent: 110500, cantidad: 2, alicuotaIva: 10.5 },
      { precioCent: 33333, cantidad: 7, alicuotaIva: 27 },
    ]);
    expect(t.total).toBe(121000 * 3 + 110500 * 2 + 33333 * 7);
    expect(t.neto + t.iva).toBe(t.total);
    expect(t.lineas).toHaveLength(3);
  });
  it('un pedido sin líneas vale cero', () => {
    expect(calcularTotales([])).toMatchObject({ neto: 0, iva: 0, total: 0 });
  });
  it('el comercio cancela hasta antes de confirmar, el personal hasta antes de entregar, el repartidor nunca', () => {
    for (const rol of ['comercio', 'admin', 'vendedor'] as const) {
      expect(puedeCancelar(rol, 'pendiente')).toBe(true);
      expect(puedeCancelar(rol, 'revisar')).toBe(true);
      for (const estado of ['entregado', 'cancelado'] as const) expect(puedeCancelar(rol, estado)).toBe(false);
    }
    for (const estado of ['confirmado', 'preparado'] as const) {
      expect(puedeCancelar('comercio', estado)).toBe(false);
      expect(puedeCancelar('admin', estado)).toBe(true);
      expect(puedeCancelar('vendedor', estado)).toBe(true);
    }
    expect(puedeCancelar('repartidor', 'pendiente')).toBe(false);
  });
});

describe('permisos', () => {
  it('sin sesión 401; el repartidor ve pedidos pero no los crea', async () => {
    expect((await request(e.app).get('/api/pedidos')).status).toBe(401);
    expect((await request(e.app).post('/api/pedidos').send({})).status).toBe(401);
    expect((await api.get(repartidor, '/api/pedidos')).status).toBe(200);
    const p = await nuevoProducto();
    expect((await pedir(repartidor, [{ productoId: p.id, cantidad: 1 }], { comercioId: await comercioId('Kiosco Don Pepe') })).status).toBe(403);
    expect((await api.post(repartidor, '/api/pedidos/1/cancelar')).status).toBe(403);
  });
});

describe('crear un pedido', () => {
  it('crea el pedido pendiente con los precios del momento, el total exacto y la fecha de entrega de la zona', async () => {
    const a = await nuevoProducto({ precio: 1210, alicuota: 21 });
    const b = await nuevoProducto({ precio: 1105, alicuota: 10.5 });
    const res = await pedir(pepe, [{ productoId: a.id, cantidad: 3 }, { productoId: b.id, cantidad: 2 }], { observaciones: '  Dejar con el encargado ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estado: 'pendiente',
      comercio: { nombre: 'Kiosco Don Pepe' },
      observaciones: 'Dejar con el encargado',
      creadoPor: 'José Ferreyra',
      cantidadLineas: 2,
      total: '5840.00', // 3 × 1210 + 2 × 1105
      subtotalNeto: '5000.00', // 3000 + 2000
      totalIva: '840.00', // 630 + 210 (calculado por línea)
      puedeCancelar: true,
    });
    expect(Number(res.body.subtotalNeto) + Number(res.body.totalIva)).toBe(Number(res.body.total));
    expect(res.body.lineas.map((l: { precioUnitario: string; cantidad: number; subtotal: string }) => [l.cantidad, l.precioUnitario, l.subtotal])).toEqual([
      [3, '1210.00', '3630.00'],
      [2, '1105.00', '2210.00'],
    ]);
    // Fecha de entrega: próximo día de reparto de Capital · Centro (lunes, miércoles, viernes).
    expect(res.body.fechaEntrega).toBe(proximaFechaDeEntrega([1, 3, 5], hoyArgentina(new Date())));
    expect(res.body.historial).toEqual([expect.objectContaining({ estado: 'pendiente', usuarioNombre: 'José Ferreyra', comentario: 'Pedido enviado' })]);
  });

  it('los números de pedido son consecutivos y el precio queda congelado aunque el producto cambie después', async () => {
    const p = await nuevoProducto({ precio: 1000 });
    const primero = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
    const segundo = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
    expect(segundo.numero).toBe(primero.numero + 1);

    await e.pool.query('UPDATE productos SET precio = 2000 WHERE id = $1', [p.id]);
    const releido = (await api.get(pepe, `/api/pedidos/${primero.id}`)).body;
    expect(releido.lineas[0].precioUnitario).toBe('1000.00');
    expect(releido.total).toBe('1000.00');
  });

  it('suma las cantidades cuando un producto viene repetido', async () => {
    const p = await nuevoProducto();
    const res = await pedir(pepe, [{ productoId: p.id, cantidad: 2 }, { productoId: p.id, cantidad: 3 }]);
    expect(res.status).toBe(201);
    expect(res.body.lineas).toHaveLength(1);
    expect(res.body.lineas[0].cantidad).toBe(5);
    expect(res.body.total).toBe('6050.00');
  });

  it('no valida el stock al enviar: se puede pedir más de lo que hay (se resuelve al confirmar)', async () => {
    const p = await nuevoProducto({ stock: 2 });
    const res = await pedir(pepe, [{ productoId: p.id, cantidad: 50 }]);
    expect(res.status).toBe(201);
    expect(res.body.lineas[0].cantidad).toBe(50);
    const { rows } = await e.pool.query('SELECT stock, stock_reservado FROM productos WHERE id = $1', [p.id]);
    expect(rows[0]).toEqual({ stock: 2, stock_reservado: 0 }); // el envío no toca el stock
  });

  it('valida las líneas: vacío, cantidades, productos y límites', async () => {
    const p = await nuevoProducto();
    for (const lineas of [[], [{ productoId: p.id, cantidad: 0 }], [{ productoId: p.id, cantidad: -2 }], [{ productoId: p.id, cantidad: 1.5 }], [{ productoId: p.id, cantidad: 10000 }], [{ productoId: 'x', cantidad: 1 }], [{ cantidad: 1 }]]) {
      expect((await pedir(pepe, lineas as never)).status, JSON.stringify(lineas)).toBe(400);
    }
    expect((await api.post(pepe, '/api/pedidos', {})).status).toBe(400);
    expect((await pedir(pepe, Array.from({ length: 101 }, (_, i) => ({ productoId: i + 1, cantidad: 1 })))).status).toBe(400);
    expect((await pedir(pepe, [{ productoId: p.id, cantidad: 5000 }, { productoId: p.id, cantidad: 6000 }])).status).toBe(400);
    expect((await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { observaciones: 'x'.repeat(501) })).status).toBe(400);
  });

  it('rechaza productos dados de baja o inexistentes, e indica cuáles', async () => {
    const baja = await nuevoProducto({ activo: false });
    const bueno = await nuevoProducto();
    const res = await pedir(pepe, [{ productoId: bueno.id, cantidad: 1 }, { productoId: baja.id, cantidad: 1 }, { productoId: 999999, cantidad: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PRODUCTOS_NO_DISPONIBLES');
    expect(res.body.error.detalles).toEqual(expect.arrayContaining([
      { productoId: baja.id, nombre: baja.nombre, motivo: 'inactivo' },
      { productoId: 999999, nombre: null, motivo: 'inexistente' },
    ]));
    expect(res.body.error.detalles).toHaveLength(2);
  });

  it('un producto de otra distribuidora cuenta como inexistente', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra D') RETURNING id");
    const ajeno = await nuevoProducto({ distribuidoraId: Number(rows[0].id) });
    const res = await pedir(pepe, [{ productoId: ajeno.id, cantidad: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.error.detalles[0]).toMatchObject({ productoId: ajeno.id, motivo: 'inexistente', nombre: null });
  });

  it('avisa si cambió el precio desde que se armó el pedido y no crea nada', async () => {
    const p = await nuevoProducto({ precio: 1000 });
    const antes = Number((await e.pool.query('SELECT COUNT(*) AS n FROM pedidos')).rows[0].n);
    await e.pool.query('UPDATE productos SET precio = 1100 WHERE id = $1', [p.id]);

    const res = await pedir(pepe, [{ productoId: p.id, cantidad: 2, precioEsperado: '1000' }]);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PRECIOS_ACTUALIZADOS');
    expect(res.body.error.detalles).toEqual([{ productoId: p.id, nombre: p.nombre, precioAnterior: '1000.00', precioActual: '1100.00' }]);
    expect(Number((await e.pool.query('SELECT COUNT(*) AS n FROM pedidos')).rows[0].n)).toBe(antes);

    // Con el precio actualizado, sí se envía (acepta coma decimal).
    expect((await pedir(pepe, [{ productoId: p.id, cantidad: 2, precioEsperado: '1100,00' }])).status).toBe(201);
  });

  it('un comercio solo puede pedir para sí mismo, aunque mande otro comercioId', async () => {
    const p = await nuevoProducto();
    const res = await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { comercioId: await comercioId('Kiosco La Esquina') });
    expect(res.status).toBe(201);
    expect(res.body.comercio.nombre).toBe('Kiosco Don Pepe');
  });

  it('un comercio sin zona no tiene fecha de entrega estimada', async () => {
    const sinZona = await comercioId('Kiosco Tito');
    await e.pool.query('UPDATE comercios SET zona_id = NULL WHERE id = $1', [sinZona]);
    await insertarUsuario(e.pool, { email: 'tito.sinzona@pedidos.test', rol: 'comercio', comercioId: sinZona });
    const tito = await iniciarSesion(e.app, 'tito.sinzona@pedidos.test');
    const p = await nuevoProducto();
    const res = await pedir(tito, [{ productoId: p.id, cantidad: 1 }]);
    expect(res.status).toBe(201);
    expect(res.body.fechaEntrega).toBeNull();
  });

  it('deja constancia en la auditoría', async () => {
    const p = await nuevoProducto();
    const res = await pedir(pepe, [{ productoId: p.id, cantidad: 2 }]);
    const { rows } = await e.pool.query("SELECT usuario_id, datos FROM auditoria WHERE accion = 'pedido.crear' AND entidad_id = $1", [res.body.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].datos).toMatchObject({ lineas: 1, total: '2420.00' });
  });
});

describe('pedido a nombre de un comercio (personal de la distribuidora)', () => {
  it('el vendedor y el administrador pueden cargarlo; hay que indicar el comercio', async () => {
    const p = await nuevoProducto();
    const id = await comercioId('Kiosco La Esquina');
    const res = await pedir(vendedor, [{ productoId: p.id, cantidad: 1 }], { comercioId: id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ comercio: { id }, creadoPor: 'Lucía Fernández' });
    expect((await pedir(admin, [{ productoId: p.id, cantidad: 1 }], { comercioId: id })).status).toBe(201);

    const sinComercio = await pedir(vendedor, [{ productoId: p.id, cantidad: 1 }]);
    expect(sinComercio.status).toBe(400);
    expect(sinComercio.body.error.detalles[0].campo).toBe('comercioId');
  });

  it('no se puede pedir a nombre de un comercio inexistente, ajeno o dado de baja', async () => {
    const p = await nuevoProducto();
    expect((await pedir(admin, [{ productoId: p.id, cantidad: 1 }], { comercioId: 999999 })).status).toBe(404);
    const inactivo = await comercioId('Kiosco Doña Juana');
    await e.pool.query('UPDATE comercios SET activo = FALSE WHERE id = $1', [inactivo]);
    const res = await pedir(admin, [{ productoId: p.id, cantidad: 1 }], { comercioId: inactivo });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('COMERCIO_INACTIVO');
  });
});

describe('idempotencia del envío', () => {
  it('reenviar con la misma clave devuelve el mismo pedido y no crea otro', async () => {
    const p = await nuevoProducto();
    const clave = `clave-${Date.now()}-1`;
    const primero = await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: clave });
    const segundo = await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: clave });
    expect(primero.status).toBe(201);
    expect(segundo.status).toBe(200);
    expect(segundo.body.id).toBe(primero.body.id);
    const { rows } = await e.pool.query('SELECT COUNT(*) AS n FROM pedidos WHERE clave_idempotencia = $1', [clave]);
    expect(Number(rows[0].n)).toBe(1);
  });

  it('cinco envíos simultáneos con la misma clave crean un solo pedido', async () => {
    const p = await nuevoProducto();
    const clave = `clave-${Date.now()}-concurrente`;
    const respuestas = await Promise.all(Array.from({ length: 5 }, () => pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: clave })));
    expect(respuestas.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
    expect(new Set(respuestas.map((r) => r.body.id)).size).toBe(1);
    const { rows } = await e.pool.query('SELECT COUNT(*) AS n FROM pedidos WHERE clave_idempotencia = $1', [clave]);
    expect(Number(rows[0].n)).toBe(1);
  });

  it('la clave es por comercio: otro comercio con la misma clave crea su propio pedido', async () => {
    const p = await nuevoProducto();
    const clave = `clave-${Date.now()}-compartida`;
    const a = await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: clave });
    const b = await pedir(esquina, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: clave });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).not.toBe(b.body.id);
  });

  it('rechaza una clave con caracteres raros', async () => {
    const p = await nuevoProducto();
    expect((await pedir(pepe, [{ productoId: p.id, cantidad: 1 }], { claveIdempotencia: "'; DROP TABLE pedidos;--" })).status).toBe(400);
  });
});

describe('listado y detalle', () => {
  it('un comercio ve solo sus pedidos; el personal ve los de todos', async () => {
    const mios = await api.get(pepe, '/api/pedidos?limite=100');
    expect(mios.status).toBe(200);
    expect(mios.body.total).toBeGreaterThan(5);
    expect(mios.body.datos.every((p: { comercio: { nombre: string } }) => p.comercio.nombre === 'Kiosco Don Pepe')).toBe(true);

    const todos = await api.get(admin, '/api/pedidos?limite=100');
    expect(new Set(todos.body.datos.map((p: { comercio: { id: number } }) => p.comercio.id)).size).toBeGreaterThan(3);
    const delRepartidor = await api.get(repartidor, '/api/pedidos?limite=5');
    expect(delRepartidor.status).toBe(200);
  });

  it('un comercio no puede mirar los pedidos de otro filtrando por comercioId', async () => {
    const otro = await comercioId('Kiosco La Esquina');
    const res = await api.get(pepe, `/api/pedidos?comercioId=${otro}&limite=100`);
    expect(res.body.datos.every((p: { comercio: { nombre: string } }) => p.comercio.nombre === 'Kiosco Don Pepe')).toBe(true);
  });

  it('ordena del más nuevo al más viejo y trae total, entrega y cantidad de líneas', async () => {
    const res = await api.get(pepe, '/api/pedidos?limite=10');
    const fechas = res.body.datos.map((p: { creadoEn: string }) => new Date(p.creadoEn).getTime());
    expect(fechas).toEqual([...fechas].sort((a, b) => b - a));
    expect(res.body.datos[0]).toMatchObject({ numero: expect.any(Number), estado: expect.any(String), total: expect.stringMatching(/^\d+\.\d{2}$/), cantidadLineas: expect.any(Number) });
  });

  it('filtra por estado (uno o varios), comercio, fechas y texto (número o nombre)', async () => {
    const entregados = await api.get(admin, '/api/pedidos?estado=entregado&limite=100');
    expect(entregados.body.datos.every((p: { estado: string }) => p.estado === 'entregado')).toBe(true);
    const varios = await api.get(admin, '/api/pedidos?estado=pendiente,revisar,confirmado,preparado&limite=100');
    expect(varios.body.total).toBeGreaterThan(0);
    expect(varios.body.datos.every((p: { estado: string }) => ['pendiente', 'revisar', 'confirmado', 'preparado'].includes(p.estado))).toBe(true);

    const id = await comercioId('Almacén Los Pinos');
    expect((await api.get(admin, `/api/pedidos?comercioId=${id}&limite=100`)).body.datos.every((p: { comercio: { id: number } }) => p.comercio.id === id)).toBe(true);

    const uno = entregados.body.datos[0];
    for (const buscar of [String(uno.numero), `%23${uno.numero}`]) {
      expect((await api.get(admin, `/api/pedidos?buscar=${buscar}`)).body.datos.map((p: { id: number }) => p.id)).toContain(uno.id);
    }
    expect((await api.get(admin, '/api/pedidos?buscar=pinos&limite=100')).body.datos.every((p: { comercio: { nombre: string } }) => /pinos/i.test(p.comercio.nombre))).toBe(true);

    const hoy = hoyArgentina(new Date());
    expect((await api.get(admin, `/api/pedidos?desde=${hoy}&hasta=${hoy}&limite=100`)).body.datos.every((p: { creadoEn: string }) => new Date(p.creadoEn).getTime() > Date.now() - 36 * 3600_000)).toBe(true);
    expect((await api.get(admin, '/api/pedidos?hasta=2020-01-01')).body.total).toBe(0);
  });

  it('valida los filtros y pagina', async () => {
    for (const consulta of ['estado=raro', 'desde=ayer', 'limite=500', 'comercioId=abc']) expect((await api.get(admin, `/api/pedidos?${consulta}`)).status, consulta).toBe(400);
    const p1 = await api.get(admin, '/api/pedidos?limite=5&pagina=1');
    const p2 = await api.get(admin, '/api/pedidos?limite=5&pagina=2');
    const ids1 = p1.body.datos.map((p: { id: number }) => p.id);
    expect(p2.body.datos.some((p: { id: number }) => ids1.includes(p.id))).toBe(false);
  });

  it('el detalle trae líneas, historial e incidencias; un pedido ajeno no existe para otro comercio', async () => {
    const buscarEnRevision = async () => (await e.pool.query("SELECT p.id, p.comercio_id FROM pedidos p JOIN pedido_incidencias i ON i.pedido_id = p.id WHERE p.estado = 'revisar' LIMIT 1")).rows[0];
    let enRevision = await buscarEnRevision();
    if (!enRevision) {
      // Los datos de ejemplo dependen de la hora del día: si no hay ningún pedido en revisión, se pasa uno pendiente a «revisar».
      const { rows: pendientes } = await e.pool.query("SELECT id, distribuidora_id FROM pedidos WHERE estado = 'pendiente' ORDER BY id LIMIT 1");
      const p = pendientes[0];
      await e.pool.query("UPDATE pedidos SET estado = 'revisar' WHERE id = $1", [p.id]);
      await e.pool.query("INSERT INTO pedido_estados_historial (distribuidora_id, pedido_id, estado_anterior, estado_nuevo) VALUES ($1, $2, 'pendiente', 'revisar')", [p.distribuidora_id, p.id]);
      await e.pool.query("INSERT INTO pedido_incidencias (distribuidora_id, pedido_id, motivo, detalle) VALUES ($1, $2, 'otro', 'Pedido de prueba en revisión')", [p.distribuidora_id, p.id]);
      enRevision = await buscarEnRevision();
    }
    const { rows: dueno } = await e.pool.query('SELECT email FROM usuarios WHERE comercio_id = $1 LIMIT 1', [enRevision.comercio_id]);
    const sesionDueno = await iniciarSesion(e.app, dueno[0].email);

    const detalle = (await api.get(sesionDueno, `/api/pedidos/${enRevision.id}`)).body;
    expect(detalle.estado).toBe('revisar');
    expect(detalle.lineas.length).toBeGreaterThan(0);
    expect(detalle.incidencias.length).toBeGreaterThan(0);
    expect(detalle.incidencias[0]).toMatchObject({ motivo: expect.any(String), resuelta: false });
    expect(detalle.historial.map((h: { estado: string }) => h.estado)).toEqual(['pendiente', 'revisar']);
    expect(detalle.puedeCancelar).toBe(true);

    expect((await api.get(admin, `/api/pedidos/${enRevision.id}`)).status).toBe(200);
    expect((await api.get(pepe, `/api/pedidos/${enRevision.id}`)).status).toBe(enRevision.comercio_id === (await comercioId('Kiosco Don Pepe')) ? 200 : 404);
    expect((await api.get(pepe, '/api/pedidos/999999')).status).toBe(404);
    expect((await api.get(pepe, '/api/pedidos/abc')).status).toBe(400);
  });

  it('un administrador de otra distribuidora no ve los pedidos', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Distribuidora Z') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.z@pedidos.test', rol: 'admin', distribuidoraId: Number(rows[0].id) });
    const adminZ = await iniciarSesion(e.app, 'admin.z@pedidos.test');
    expect((await api.get(adminZ, '/api/pedidos')).body.total).toBe(0);
    const algunPedido = (await api.get(admin, '/api/pedidos?limite=1')).body.datos[0];
    expect((await api.get(adminZ, `/api/pedidos/${algunPedido.id}`)).status).toBe(404);
    expect((await api.post(adminZ, `/api/pedidos/${algunPedido.id}/cancelar`)).status).toBe(404);
  });
});

describe('cancelar un pedido', () => {
  it('el comercio cancela su pedido pendiente y queda en el historial con el motivo', async () => {
    const p = await nuevoProducto();
    const pedido = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
    const res = await api.post(pepe, `/api/pedidos/${pedido.id}/cancelar`, { motivo: 'Me equivoqué de producto' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'cancelado', puedeCancelar: false });
    expect(res.body.historial.map((h: { estado: string }) => h.estado)).toEqual(['pendiente', 'cancelado']);
    expect(res.body.historial[1]).toMatchObject({ comentario: 'Me equivoqué de producto', usuarioNombre: 'José Ferreyra' });
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion = 'pedido.cancelar' AND entidad_id = $1", [pedido.id]);
    expect(rows).toHaveLength(1);
  });

  it('no se puede cancelar dos veces ni un pedido confirmado, preparado o entregado', async () => {
    const p = await nuevoProducto();
    const cancelado = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
    await api.post(pepe, `/api/pedidos/${cancelado.id}/cancelar`);
    const dos = await api.post(pepe, `/api/pedidos/${cancelado.id}/cancelar`);
    expect(dos.status).toBe(409);
    expect(dos.body.error.codigo).toBe('TRANSICION_NO_PERMITIDA');

    for (const estado of ['confirmado', 'preparado', 'entregado']) {
      const pedido = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
      await e.pool.query('UPDATE pedidos SET estado = $2 WHERE id = $1', [pedido.id, estado]);
      const res = await api.post(pepe, `/api/pedidos/${pedido.id}/cancelar`);
      expect(res.status, estado).toBe(409);
      expect(res.body.error.codigo).toBe('TRANSICION_NO_PERMITIDA');
    }
  });

  it('un pedido en revisión también se puede cancelar', async () => {
    const p = await nuevoProducto();
    const pedido = (await pedir(pepe, [{ productoId: p.id, cantidad: 1 }])).body;
    await e.pool.query("UPDATE pedidos SET estado = 'revisar' WHERE id = $1", [pedido.id]);
    expect((await api.post(pepe, `/api/pedidos/${pedido.id}/cancelar`)).body.estado).toBe('cancelado');
  });

  it('un comercio no puede cancelar pedidos de otro, y el personal sí puede cancelar los pendientes', async () => {
    const p = await nuevoProducto();
    const deEsquina = (await pedir(esquina, [{ productoId: p.id, cantidad: 1 }])).body;
    expect((await api.post(pepe, `/api/pedidos/${deEsquina.id}/cancelar`)).status).toBe(404);
    const porVendedor = await api.post(vendedor, `/api/pedidos/${deEsquina.id}/cancelar`, { motivo: 'A pedido del comercio' });
    expect(porVendedor.status).toBe(200);
    expect(porVendedor.body.historial.at(-1)).toMatchObject({ estado: 'cancelado', usuarioNombre: 'Lucía Fernández' });
  });

  it('un pedido cancelado no cuenta para "repetir último pedido"', async () => {
    const p = await nuevoProducto();
    const pedido = (await pedir(esquina, [{ productoId: p.id, cantidad: 4 }])).body;
    await api.post(esquina, `/api/pedidos/${pedido.id}/cancelar`);
    const repetir = (await api.get(esquina, '/api/pedidos/ultimo/repetir')).body;
    expect(repetir.pedido?.id).not.toBe(pedido.id);
  });
});

describe('repetir un pedido', () => {
  it('devuelve las líneas del último pedido con el precio y la disponibilidad actuales', async () => {
    const hay = await nuevoProducto({ precio: 1000, stock: 100 });
    const pocas = await nuevoProducto({ precio: 500, stock: 3 });
    const sinStock = await nuevoProducto({ precio: 800, stock: 0 });
    await e.pool.query('UPDATE productos SET stock_minimo = 5 WHERE id = ANY($1)', [[hay.id, pocas.id, sinStock.id]]);
    const pedido = (await pedir(esquina, [{ productoId: hay.id, cantidad: 4 }, { productoId: pocas.id, cantidad: 2 }, { productoId: sinStock.id, cantidad: 1 }])).body;
    await e.pool.query('UPDATE productos SET precio = 1500 WHERE id = $1', [hay.id]); // sube después de pedir

    const res = await api.get(esquina, '/api/pedidos/ultimo/repetir');
    expect(res.status).toBe(200);
    expect(res.body.pedido.id).toBe(pedido.id);
    const porId = new Map<number, { cantidad: number; precio: string; disponibilidad: string }>(res.body.lineas.map((l: { productoId: number }) => [l.productoId, l as never]));
    expect(porId.get(hay.id)).toMatchObject({ cantidad: 4, precio: '1500.00', disponibilidad: 'disponible' }); // precio actual, no el de aquella vez
    expect(porId.get(pocas.id)).toMatchObject({ cantidad: 2, disponibilidad: 'ultimas' });
    expect(porId.get(sinStock.id)).toMatchObject({ disponibilidad: 'sin_stock' });
  });

  it('omite (e informa) los productos que ya no están en el catálogo', async () => {
    const vigente = await nuevoProducto();
    const retirado = await nuevoProducto();
    const pedido = (await pedir(esquina, [{ productoId: vigente.id, cantidad: 1 }, { productoId: retirado.id, cantidad: 1 }])).body;
    await e.pool.query('UPDATE productos SET activo = FALSE WHERE id = $1', [retirado.id]);
    const res = (await api.get(esquina, `/api/pedidos/${pedido.id}/repetir`)).body;
    expect(res.lineas.map((l: { productoId: number }) => l.productoId)).toEqual([vigente.id]);
    expect(res.omitidos).toEqual([retirado.nombre]);
  });

  it('un comercio sin pedidos no tiene nada para repetir; no se pueden repetir pedidos ajenos ni lo hace el personal', async () => {
    const { rows: nuevoComercio } = await e.pool.query("INSERT INTO comercios (distribuidora_id, nombre) VALUES ((SELECT MIN(id) FROM distribuidoras), 'Comercio recién abierto') RETURNING id");
    await insertarUsuario(e.pool, { email: 'nuevo.sinpedidos@pedidos.test', rol: 'comercio', comercioId: Number(nuevoComercio[0].id) });
    const nuevo = await iniciarSesion(e.app, 'nuevo.sinpedidos@pedidos.test');
    expect((await api.get(nuevo, '/api/pedidos/ultimo/repetir')).body).toEqual({ pedido: null, lineas: [], omitidos: [] });

    const ajeno = (await api.get(admin, `/api/pedidos?comercioId=${await comercioId('Kiosco La Esquina')}&limite=1`)).body.datos[0];
    expect((await api.get(pepe, `/api/pedidos/${ajeno.id}/repetir`)).status).toBe(404);
    expect((await api.get(admin, '/api/pedidos/ultimo/repetir')).status).toBe(403);
    expect((await api.get(vendedor, `/api/pedidos/${ajeno.id}/repetir`)).status).toBe(403);
  });
});
