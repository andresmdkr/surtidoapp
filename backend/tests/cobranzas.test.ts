import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let repartidor: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
};

const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);

/** Comercio nuevo, sin historial, con su usuario ya logueado. */
async function nuevoComercio(limite: number | null = null) {
  const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, limite_credito) VALUES ($1, $2, $3) RETURNING id', [await distribuidoraId(), `Comercio de cobranzas ${++n}`, limite]);
  const id = rows[0].id as number;
  const email = `cobranzas${n}@example.com`;
  await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: id });
  return { id, sesion: await iniciarSesion(e.app, email) };
}

/** Un pedido de `monto` pesos (IVA incluido) entregado: genera la deuda en la cuenta corriente. */
async function entregarPedidoDe(c: { id: number; sesion: SesionDePrueba }, monto: number): Promise<number> {
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, $3, 21, 100) RETURNING id', [await distribuidoraId(), `Producto de cobranzas ${++n}`, monto]);
  const pedido = await api.post(c.sesion, '/api/pedidos', { lineas: [{ productoId: rows[0].id, cantidad: 1 }] });
  expect(pedido.status).toBe(201);
  const id = pedido.body.id as number;
  expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(true);
  await api.post(admin, `/api/pedidos/${id}/preparar`);
  expect((await api.post(admin, `/api/pedidos/${id}/entregar`)).status).toBe(200);
  return id;
}

/** Vence una deuda hace `dias` días (el libro es inmutable: se salta el trigger solo en la prueba). */
async function vencerDeuda(pedidoId: number, dias: number): Promise<void> {
  await e.pool.query('ALTER TABLE movimientos_cuenta DISABLE TRIGGER movimientos_cuenta_inmutable');
  await e.pool.query('UPDATE movimientos_cuenta SET fecha_vencimiento = CURRENT_DATE - $2::int WHERE pedido_id = $1', [pedidoId, dias]);
  await e.pool.query('ALTER TABLE movimientos_cuenta ENABLE TRIGGER movimientos_cuenta_inmutable');
}

let clave = 0;
const pagar = (s: SesionDePrueba, comercioId: number, monto: string | number, extra: Record<string, unknown> = {}) =>
  api.post(s, '/api/pagos', { comercioId, monto, medio: 'efectivo', claveIdempotencia: `cobro-prueba-${Date.now()}-${++clave}`, ...extra });
const cuenta = async (id: number) => (await api.get(admin, `/api/cobranzas/comercios/${id}/cuenta`)).body;

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
  repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('permisos', () => {
  it('el comercio no cobra ni ve cobranzas; el vendedor y el repartidor cobran; solo el administrativo y el admin anulan', async () => {
    const c = await nuevoComercio();
    expect((await request(e.app).get('/api/cobranzas/resumen')).status).toBe(401);
    expect((await pagar(c.sesion, c.id, 100)).status).toBe(403);
    expect((await api.get(c.sesion, '/api/cobranzas/resumen')).status).toBe(403);
    expect((await api.get(c.sesion, `/api/cobranzas/comercios/${c.id}/cuenta`)).status).toBe(403);
    expect((await api.get(c.sesion, '/api/pagos')).status).toBe(403);

    expect((await api.get(vendedor, '/api/cobranzas/resumen')).status).toBe(200);
    expect((await pagar(vendedor, c.id, 100)).status).toBe(201);

    expect((await api.get(repartidor, '/api/cobranzas/resumen')).status).toBe(403);
    const pago = await pagar(repartidor, c.id, 100);
    expect(pago.status).toBe(201);
    expect((await api.post(repartidor, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'error' })).status).toBe(403);
    expect((await api.post(vendedor, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'error' })).status).toBe(403);
  });

  it('el administrativo cobra, anula y ve cobranzas; el depósito no entra', async () => {
    const c = await nuevoComercio();
    await insertarUsuario(e.pool, { email: 'administrativo.cobranzas@example.com', rol: 'administrativo' });
    await insertarUsuario(e.pool, { email: 'deposito.cobranzas@example.com', rol: 'deposito' });
    const administrativo = await iniciarSesion(e.app, 'administrativo.cobranzas@example.com');
    const deposito = await iniciarSesion(e.app, 'deposito.cobranzas@example.com');
    expect((await api.get(administrativo, '/api/cobranzas/resumen')).status).toBe(200);
    const pago = await pagar(administrativo, c.id, 100);
    expect(pago.status).toBe(201);
    expect((await api.post(administrativo, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'error de carga' })).status).toBe(200);
    expect((await api.get(deposito, '/api/cobranzas/resumen')).status).toBe(403);
    expect((await pagar(deposito, c.id, 100)).status).toBe(403);
  });
});

describe('registrar un pago', () => {
  it('se imputa a la deuda más antigua primero y deja el resto pendiente', async () => {
    const c = await nuevoComercio();
    const vieja = await entregarPedidoDe(c, 1000);
    const nueva = await entregarPedidoDe(c, 2000);
    await vencerDeuda(vieja, 10);
    await vencerDeuda(nueva, -5); // vence dentro de 5 días
    expect(await cuenta(c.id)).toMatchObject({ saldo: '3000.00', vencido: '1000.00' });

    const res = await pagar(admin, c.id, '1500,50', { medio: 'transferencia', referencia: ' CBU 0001 ' });
    expect(res.status).toBe(201);
    expect(res.body.pago).toMatchObject({ monto: '1500.50', medio: 'transferencia', referencia: 'CBU 0001', aplicado: '1500.50', anulado: false, comercio: { id: c.id } });
    expect(res.body.cuenta).toMatchObject({ saldo: '1499.50', vencido: '0.00' });
    expect(res.body.cuenta.deudas).toHaveLength(1); // la vieja quedó paga y la nueva a medias
    expect(res.body.cuenta.deudas[0]).toMatchObject({ pedidoId: nueva, importe: '2000.00', pendiente: '1499.50', vencida: false });
  });

  it('lo que sobra queda como saldo a favor y cubre la próxima entrega', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 3000);
    const res = await pagar(admin, c.id, 5000);
    expect(res.body.pago.aplicado).toBe('3000.00');
    expect(res.body.cuenta).toMatchObject({ saldo: '-2000.00', vencido: '0.00', deudas: [] });
    await entregarPedidoDe(c, 1000);
    const despues = await cuenta(c.id);
    expect(despues).toMatchObject({ saldo: '-1000.00', deudas: [] }); // el saldo a favor pagó la entrega nueva
  });

  it('reintentar con la misma clave devuelve el mismo pago y no cobra dos veces', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 1000);
    const cuerpo = { comercioId: c.id, monto: '400', medio: 'efectivo', claveIdempotencia: 'clave-unica-0001' };
    const a = await api.post(admin, '/api/pagos', cuerpo);
    const b = await api.post(admin, '/api/pagos', cuerpo);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.pago.id).toBe(a.body.pago.id);
    expect((await cuenta(c.id)).saldo).toBe('600.00');
  });

  it('dos envíos simultáneos con la misma clave registran un solo pago', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 1000);
    const cuerpo = { comercioId: c.id, monto: '250', medio: 'efectivo', claveIdempotencia: 'clave-simultanea-1' };
    const respuestas = await Promise.all([api.post(admin, '/api/pagos', cuerpo), api.post(admin, '/api/pagos', cuerpo), api.post(admin, '/api/pagos', cuerpo)]);
    expect(new Set(respuestas.map((r) => r.body.pago.id)).size).toBe(1);
    expect((await cuenta(c.id)).saldo).toBe('750.00');
  });

  it('valida el monto, el medio y el comercio', async () => {
    const c = await nuevoComercio();
    for (const monto of [0, '0,00', -5, '12.345', 'abc', '']) expect((await pagar(admin, c.id, monto)).status).toBe(400);
    expect((await pagar(admin, c.id, 100, { medio: 'bitcoin' })).status).toBe(400);
    expect((await pagar(admin, c.id, 100, { referencia: 'x'.repeat(101) })).status).toBe(400);
    expect((await pagar(admin, 999_999, 100)).status).toBe(404);
    expect((await e.pool.query('SELECT 1 FROM pagos WHERE comercio_id = $1', [c.id])).rows).toHaveLength(0);
  });

  it('la cuenta de otra distribuidora no se toca', async () => {
    const c = await nuevoComercio();
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre, cuit) VALUES ('Otra', '30-71234567-8') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.otra.cobranzas@example.com', rol: 'admin', distribuidoraId: rows[0].id });
    const otra = await iniciarSesion(e.app, 'admin.otra.cobranzas@example.com');
    expect((await pagar(otra, c.id, 100)).status).toBe(404);
    expect((await api.get(otra, `/api/cobranzas/comercios/${c.id}/cuenta`)).status).toBe(404);
    expect((await api.get(otra, `/api/cobranzas/comercios/${c.id}/movimientos`)).status).toBe(404);
    const pago = await pagar(admin, c.id, 100);
    expect((await api.post(otra, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'prueba' })).status).toBe(404);
    expect((await api.get(otra, '/api/pagos?comercioId=' + c.id)).body.datos).toHaveLength(0);
  });
});

describe('anular un pago', () => {
  it('deja el rastro, devuelve la deuda y no se puede anular dos veces', async () => {
    const c = await nuevoComercio();
    const pedido = await entregarPedidoDe(c, 2000);
    await vencerDeuda(pedido, 3);
    const pago = await pagar(admin, c.id, 2000);
    expect(await cuenta(c.id)).toMatchObject({ saldo: '0.00', vencido: '0.00', deudas: [] });

    expect((await api.post(admin, `/api/pagos/${pago.body.pago.id}/anular`, {})).status).toBe(400); // falta el motivo
    const res = await api.post(admin, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'Se cargó al comercio equivocado' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ anulado: true, motivoAnulacion: 'Se cargó al comercio equivocado' });
    expect(await cuenta(c.id)).toMatchObject({ saldo: '2000.00', vencido: '2000.00' });
    expect((await cuenta(c.id)).deudas[0]).toMatchObject({ pedidoId: pedido, pendiente: '2000.00', vencida: true, diasAtraso: 3 });

    const otra = await api.post(admin, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'otra vez' });
    expect(otra.status).toBe(409);
    expect(otra.body.error.codigo).toBe('PAGO_YA_ANULADO');
    expect((await api.post(admin, '/api/pagos/999999/anular', { motivo: 'no existe' })).status).toBe(404);

    const libro = (await api.get(admin, `/api/cobranzas/comercios/${c.id}/movimientos`)).body;
    expect(libro.datos.map((m: { origen: string }) => m.origen)).toEqual(['anulacion_pago', 'pago', 'pedido']);
  });

  it('otro pago con saldo libre pasa a cubrir la deuda que vuelve a quedar pendiente', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 1000);
    const primero = await pagar(admin, c.id, 1000);
    const extra = await pagar(admin, c.id, 700); // saldo a favor, sin deuda que cubrir
    expect(extra.body.pago.aplicado).toBe('0.00');
    await api.post(admin, `/api/pagos/${primero.body.pago.id}/anular`, { motivo: 'Cheque rechazado' });
    expect(await cuenta(c.id)).toMatchObject({ saldo: '300.00' });
    expect((await cuenta(c.id)).deudas[0]).toMatchObject({ pendiente: '300.00' }); // los 700 del segundo pago cubrieron parte
  });
});

describe('libro de la cuenta corriente', () => {
  it('muestra los movimientos del más nuevo al más viejo con el saldo acumulado', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 1000);
    await entregarPedidoDe(c, 500);
    await pagar(admin, c.id, 700, { medio: 'transferencia' });
    const res = await api.get(admin, `/api/cobranzas/comercios/${c.id}/movimientos`);
    expect(res.body.total).toBe(3);
    expect(res.body.datos.map((m: { tipo: string; importe: string; saldoResultante: string }) => [m.tipo, m.importe, m.saldoResultante])).toEqual([
      ['credito', '700.00', '800.00'],
      ['debito', '500.00', '1500.00'],
      ['debito', '1000.00', '1000.00'],
    ]);
    expect(res.body.datos[0]).toMatchObject({ origen: 'pago', medio: 'transferencia' });
    expect(res.body.datos[1]).toMatchObject({ origen: 'pedido', pedidoNumero: expect.any(Number), fechaVencimiento: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    const pagina = await api.get(admin, `/api/cobranzas/comercios/${c.id}/movimientos?limite=2&pagina=2`);
    expect(pagina.body.datos).toHaveLength(1);
  });
});

describe('deudores y resumen', () => {
  it('lista a los comercios con deuda, los vencidos primero, y calcula los totales', async () => {
    const c = await nuevoComercio();
    const pedido = await entregarPedidoDe(c, 4000);
    await vencerDeuda(pedido, 15);
    const lista = await api.get(admin, `/api/cobranzas/deudores?vencidos=true&buscar=${encodeURIComponent((await cuenta(c.id)).comercio.nombre)}`);
    const fila = lista.body.datos.find((d: { id: number }) => d.id === c.id);
    expect(fila).toMatchObject({ saldo: '4000.00', vencido: '4000.00', diasAtraso: 15, ultimoPago: null });
    const todas = (await api.get(admin, '/api/cobranzas/deudores?limite=100')).body.datos as { vencido: string; saldo: string }[];
    expect(todas.every((d) => Number(d.saldo) > 0)).toBe(true);
    const orden = todas.map((d) => Number(d.vencido));
    expect(orden).toEqual([...orden].sort((a, b) => b - a));

    const antes = (await api.get(admin, '/api/cobranzas/resumen')).body;
    await pagar(admin, c.id, 1000);
    const despues = (await api.get(admin, '/api/cobranzas/resumen')).body;
    expect(Number(despues.cobradoMes) - Number(antes.cobradoMes)).toBe(1000);
    expect(Number(antes.vencido) - Number(despues.vencido)).toBe(1000);
    expect(despues.comerciosConDeuda).toBeGreaterThanOrEqual(1);
    expect(Number(despues.aCobrar)).toBeGreaterThanOrEqual(0);
  });
});

describe('estado de las cuentas: a favor, al día y todos', () => {
  it('lista los comercios con saldo a favor y los que están al día, y suma lo pagado de más', async () => {
    const c = await nuevoComercio();
    await entregarPedidoDe(c, 1000);
    await pagar(admin, c.id, 1500); // 500 de más
    const antes = (await api.get(admin, '/api/cobranzas/resumen')).body;
    const nombre = encodeURIComponent((await cuenta(c.id)).comercio.nombre);
    const aFavor = (await api.get(admin, `/api/cobranzas/deudores?estado=a_favor&buscar=${nombre}`)).body.datos;
    expect(aFavor).toHaveLength(1);
    expect(aFavor[0]).toMatchObject({ id: c.id, saldo: '-500.00' });
    expect((await api.get(admin, `/api/cobranzas/deudores?estado=deuda&buscar=${nombre}`)).body.datos).toHaveLength(0);
    expect(Number(antes.aFavor)).toBeGreaterThanOrEqual(500);
    expect(antes.comerciosAFavor).toBeGreaterThanOrEqual(1);

    const d = await nuevoComercio();
    const alDia = (await api.get(admin, `/api/cobranzas/deudores?estado=al_dia&buscar=${encodeURIComponent((await cuenta(d.id)).comercio.nombre)}`)).body.datos;
    expect(alDia[0]).toMatchObject({ id: d.id, saldo: '0.00' });
    const todos = (await api.get(admin, `/api/cobranzas/deudores?estado=todos&limite=100&buscar=${nombre}`)).body.datos;
    expect(todos.map((x: { id: number }) => x.id)).toContain(c.id);
  });

  it('el parámetro vencidos de antes sigue funcionando', async () => {
    const lista = (await api.get(admin, '/api/cobranzas/deudores?vencidos=true&limite=100')).body.datos as { vencido: string }[];
    expect(lista.every((d) => Number(d.vencido) > 0)).toBe(true);
  });

  it('los pagos de todos los comercios se pueden listar sin filtrar (pagos recientes)', async () => {
    const c = await nuevoComercio();
    await pagar(admin, c.id, 123);
    const res = await api.get(admin, '/api/pagos?limite=5');
    expect(res.status).toBe(200);
    expect(res.body.datos.length).toBeGreaterThan(0);
    expect(res.body.datos[0]).toHaveProperty('comercio.nombre');
  });
});

describe('mis cobros (lo que registró cada persona)', () => {
  it('el repartidor ve solo los cobros que hizo él, con lo cobrado hoy sin contar los anulados; el comercio no entra', async () => {
    const c = await nuevoComercio();
    const mio = await pagar(repartidor, c.id, 500);
    await pagar(repartidor, c.id, 300);
    await pagar(vendedor, c.id, 9999); // de otra persona: no aparece
    const anulado = await pagar(repartidor, c.id, 100);
    await api.post(admin, `/api/pagos/${anulado.body.pago.id}/anular`, { motivo: 'prueba' });

    const res = await api.get(repartidor, '/api/pagos/mios?limite=50');
    expect(res.status).toBe(200);
    const montos = res.body.datos.filter((p: { comercio: { id: number } }) => p.comercio.id === c.id).map((p: { monto: string }) => p.monto);
    expect(montos).toEqual(['100.00', '300.00', '500.00']); // del más nuevo al más viejo; el de 9999 no está
    expect(res.body.datos.some((p: { id: number }) => p.id === mio.body.pago.id)).toBe(true);
    expect(res.body.datos.find((p: { id: number }) => p.id === anulado.body.pago.id)).toMatchObject({ anulado: true });
    expect(Number(res.body.cobradoHoy)).toBeGreaterThanOrEqual(800);
    expect(res.body.cantidadHoy).toBeGreaterThanOrEqual(2);
    // Con el monto anulado fuera de la cuenta: 500 + 300 (+ lo que ya hubiera cobrado antes en la base de pruebas).
    const total = res.body.datos.filter((p: { anulado: boolean; fecha: string }) => !p.anulado).reduce((s: number, p: { monto: string }) => s + Number(p.monto), 0);
    expect(Number(res.body.cobradoHoy)).toBeLessThanOrEqual(total);

    expect((await api.get(c.sesion, '/api/pagos/mios')).status).toBe(403);
    expect((await request(e.app).get('/api/pagos/mios')).status).toBe(401);
  });
});

describe('listado de pagos y cuenta propia del comercio', () => {
  it('filtra por medio y por anulados', async () => {
    const c = await nuevoComercio();
    const a = await pagar(admin, c.id, 100, { medio: 'efectivo' });
    await pagar(admin, c.id, 200, { medio: 'transferencia' });
    await api.post(admin, `/api/pagos/${a.body.pago.id}/anular`, { motivo: 'prueba' });
    const todos = await api.get(admin, `/api/pagos?comercioId=${c.id}`);
    expect(todos.body.total).toBe(2);
    expect((await api.get(admin, `/api/pagos?comercioId=${c.id}&anulados=false`)).body.datos.map((p: { monto: string }) => p.monto)).toEqual(['200.00']);
    expect((await api.get(admin, `/api/pagos?comercioId=${c.id}&medio=efectivo`)).body.datos[0]).toMatchObject({ anulado: true, registradoPor: expect.any(String) });
  });

  it('cada comercio ve solo lo suyo: saldo, deudas, movimientos y pagos', async () => {
    const mio = await nuevoComercio(5000);
    const otro = await nuevoComercio();
    await entregarPedidoDe(mio, 1200);
    await entregarPedidoDe(otro, 9999);
    await pagar(admin, mio.id, 200);
    await pagar(admin, otro.id, 99);

    const res = await api.get(mio.sesion, '/api/mi-cuenta');
    expect(res.body).toMatchObject({ comercio: { id: mio.id }, saldo: '1000.00', limiteCredito: '5000.00', creditoDisponible: '4000.00' });
    expect(res.body.deudas).toHaveLength(1);
    expect((await api.get(mio.sesion, '/api/mi-cuenta/movimientos')).body.total).toBe(2);
    const pagos = await api.get(mio.sesion, `/api/mi-cuenta/pagos?comercioId=${otro.id}`); // el parámetro se ignora
    expect(pagos.body.datos.map((p: { comercio: { id: number } }) => p.comercio.id)).toEqual([mio.id]);
    expect((await api.get(admin, '/api/mi-cuenta')).status).toBe(403);
  });
});

describe('auditoría', () => {
  it('registra cada cobro y cada anulación', async () => {
    const c = await nuevoComercio();
    const pago = await pagar(admin, c.id, 100);
    await api.post(admin, `/api/pagos/${pago.body.pago.id}/anular`, { motivo: 'prueba de auditoría' });
    const { rows } = await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'pago' AND entidad_id = $1 ORDER BY id", [pago.body.pago.id]);
    expect(rows.map((r) => r.accion)).toEqual(['pago.registrar', 'pago.anular']);
  });
});
