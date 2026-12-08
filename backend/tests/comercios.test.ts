import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { armarCuit } from '../src/dominio/cuit.js';
import { proximaFechaDeEntrega } from '../src/dominio/entregas.js';
import { hoyArgentina } from '../src/dominio/fechas.js';
import { calcularCuenta } from '../src/modulos/comercios/comercios.servicio.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, PASSWORD_DE_PRUEBA, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};

/** Un CUIT válido y distinto en cada llamada. */
const cuitNuevo = (prefijo: '20' | '30' = '20'): string => {
  for (let doc = 10_000_000 + ++n * 7919; ; doc++) {
    const cuit = armarCuit(prefijo, doc);
    if (cuit) return cuit;
  }
};
const nuevoComercio = (extra: Record<string, unknown> = {}) =>
  api.post(admin, '/api/comercios', { nombre: `Comercio de prueba ${++n}`, condicionIva: 'monotributo', cuit: cuitNuevo(), limiteCredito: '500000', ...extra });
const zonaId = async (nombre: string): Promise<number> => Number((await e.pool.query('SELECT id FROM zonas WHERE nombre = $1', [nombre])).rows[0].id);
const comercioPorNombre = async (nombre: string): Promise<number> => Number((await e.pool.query('SELECT id FROM comercios WHERE nombre = $1', [nombre])).rows[0].id);

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('calcularCuenta (dominio)', () => {
  it('calcula crédito disponible y detecta cuando se excede el límite', () => {
    expect(calcularCuenta('300000.00', '50000.00', '500000.00')).toEqual({ saldo: '300000.00', vencido: '50000.00', limiteCredito: '500000.00', creditoDisponible: '200000.00', excedido: false });
    expect(calcularCuenta('600000.50', '0', '500000')).toMatchObject({ creditoDisponible: '-100000.50', excedido: true });
  });
  it('sin tope no hay crédito disponible que calcular y nunca se excede', () => {
    expect(calcularCuenta('9999999.00', '0', null)).toMatchObject({ limiteCredito: null, creditoDisponible: null, excedido: false });
  });
  it('un comercio de solo contado (límite 0) se excede apenas debe algo', () => {
    expect(calcularCuenta('0.00', '0', '0')).toMatchObject({ creditoDisponible: '0.00', excedido: false });
    expect(calcularCuenta('0.01', '0', '0').excedido).toBe(true);
  });
});

describe('permisos', () => {
  it('administrador, vendedor y repartidor ven los comercios; solo el administrador los modifica; el comercio no accede', async () => {
    expect((await request(e.app).get('/api/comercios')).status).toBe(401);
    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    const repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const id = await comercioPorNombre('Kiosco Don Pepe');
    for (const s of [admin, vendedor, repartidor]) {
      expect((await api.get(s, '/api/comercios')).status).toBe(200);
      expect((await api.get(s, `/api/comercios/${id}`)).status).toBe(200);
    }
    for (const s of [vendedor, repartidor, comercio]) {
      expect((await api.post(s, '/api/comercios', { nombre: 'Intruso', condicionIva: 'consumidor_final' })).status).toBe(403);
      expect((await api.patch(s, `/api/comercios/${id}`, { limiteCredito: '99999999' })).status).toBe(403);
    }
    expect((await api.get(comercio, '/api/comercios')).status).toBe(403);
    expect((await api.get(comercio, `/api/comercios/${id}`)).status).toBe(403);
  });

  it('el detalle muestra la cuenta a quien puede verla y los usuarios solo al administrador', async () => {
    const id = await comercioPorNombre('Kiosco Don Pepe');
    const detalleAdmin = (await api.get(admin, `/api/comercios/${id}`)).body;
    expect(detalleAdmin.cuenta).toBeDefined();
    expect(detalleAdmin.usuarios.map((u: { email: string }) => u.email)).toContain('kiosco.don.pepe@example.com');

    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    const detalleVendedor = (await api.get(vendedor, `/api/comercios/${id}`)).body;
    expect(detalleVendedor.cuenta).toBeDefined();
    expect(detalleVendedor).not.toHaveProperty('usuarios');
    // Tampoco se filtran datos de las cuentas de acceso (el email que aparece es el de contacto del comercio).
    expect(JSON.stringify(detalleVendedor)).not.toMatch(/ultimoAccesoEn|debeCambiarPassword/);
  });
});

describe('listado', () => {
  it('pagina, ordena por nombre y trae zona y cuenta', async () => {
    const res = await api.get(admin, '/api/comercios?limite=10');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ pagina: 1, limite: 10, total: 30 });
    expect(res.body.datos).toHaveLength(10);
    const nombres: string[] = res.body.datos.map((c: { nombre: string }) => c.nombre);
    expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, 'es')));
    expect(res.body.datos[0]).toMatchObject({ zona: { nombre: expect.any(String) }, cuenta: { saldo: expect.any(String), vencido: expect.any(String) } });
  });

  it('filtra por zona, condición frente al IVA, estado y texto (nombre, CUIT, dirección)', async () => {
    const rawson = await zonaId('Rawson');
    const porZona = await api.get(admin, `/api/comercios?zonaId=${rawson}&limite=100`);
    expect(porZona.body.total).toBeGreaterThan(3);
    expect(porZona.body.datos.every((c: { zona: { id: number } }) => c.zona.id === rawson)).toBe(true);

    const ri = await api.get(admin, '/api/comercios?condicionIva=responsable_inscripto&limite=100');
    expect(ri.body.datos.every((c: { condicionIva: string }) => c.condicionIva === 'responsable_inscripto')).toBe(true);

    const porNombre = await api.get(admin, '/api/comercios?buscar=don pepe');
    expect(porNombre.body.datos.map((c: { nombre: string }) => c.nombre)).toContain('Kiosco Don Pepe');
    const cuit = (await e.pool.query("SELECT cuit FROM comercios WHERE nombre = 'Almacén Los Pinos'")).rows[0].cuit as string;
    const porCuit = await api.get(admin, `/api/comercios?buscar=${cuit.slice(3, 9)}`);
    expect(porCuit.body.datos.map((c: { nombre: string }) => c.nombre)).toContain('Almacén Los Pinos');
    const porDireccion = await api.get(admin, '/api/comercios?buscar=Ruta 40');
    expect(porDireccion.body.datos.map((c: { nombre: string }) => c.nombre)).toContain('Maxikiosco El Cruce');

    expect((await api.get(admin, '/api/comercios?estado=inactivos')).body.total).toBe(0);
  });

  it('filtra por deuda y ordena por saldo', async () => {
    const conSaldo = await api.get(admin, '/api/comercios?deuda=con_saldo&limite=100');
    expect(conSaldo.body.total).toBeGreaterThan(5);
    expect(conSaldo.body.datos.every((c: { cuenta: { saldo: string } }) => Number(c.cuenta.saldo) > 0)).toBe(true);

    const vencida = await api.get(admin, '/api/comercios?deuda=vencida&limite=100');
    expect(vencida.body.total).toBeGreaterThan(0);
    expect(vencida.body.total).toBeLessThanOrEqual(conSaldo.body.total);
    expect(vencida.body.datos.every((c: { cuenta: { vencido: string } }) => Number(c.cuenta.vencido) > 0)).toBe(true);

    const porSaldo = await api.get(admin, '/api/comercios?orden=saldo&direccion=desc&limite=100');
    const saldos = porSaldo.body.datos.map((c: { cuenta: { saldo: string } }) => Number(c.cuenta.saldo));
    expect(saldos).toEqual([...saldos].sort((a, b) => b - a));
  });

  it('sin zona: lista los comercios sin zona asignada', async () => {
    const c = (await nuevoComercio({ zonaId: null })).body;
    const res = await api.get(admin, '/api/comercios?zonaId=sin');
    expect(res.body.datos.map((x: { id: number }) => x.id)).toContain(c.id);
    expect(res.body.datos.every((x: { zona: unknown }) => x.zona === null)).toBe(true);
  });

  it('el repartidor ve la cuenta pero no puede filtrar ni ordenar por deuda sin permiso de verla', async () => {
    const repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
    expect((await api.get(repartidor, '/api/comercios?orden=saldo')).status).toBe(200); // puede registrar pagos: ve saldos
  });

  it('valida los parámetros y toma literales los comodines', async () => {
    expect((await api.get(admin, '/api/comercios?limite=500')).status).toBe(400);
    expect((await api.get(admin, '/api/comercios?zonaId=abc')).status).toBe(400);
    expect((await api.get(admin, '/api/comercios?condicionIva=otra')).status).toBe(400);
    expect((await api.get(admin, '/api/comercios?buscar=%25')).body.total).toBe(0);
  });
});

describe('mi comercio (vista del propio comercio)', () => {
  it('un comercio ve su zona con la próxima entrega y el estado de su cuenta, y nada más', async () => {
    const pepe = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const res = await api.get(pepe, '/api/mi-comercio');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Kiosco Don Pepe', zona: { nombre: 'Capital · Centro', diasEntrega: [1, 3, 5] }, cuenta: { limiteCredito: '1500000.00', excedido: false } });
    expect(res.body.zona.proximaEntrega).toBe(proximaFechaDeEntrega([1, 3, 5], hoyArgentina(new Date())));
    expect(Object.keys(res.body).sort()).toEqual(['cuenta', 'id', 'nombre', 'zona']);
  });

  it('no es para el personal de la distribuidora ni para quien no inició sesión', async () => {
    expect((await request(e.app).get('/api/mi-comercio')).status).toBe(401);
    for (const email of ['admin@marquez.test', 'vendedor@marquez.test', 'repartidor@marquez.test']) {
      expect((await api.get(await iniciarSesion(e.app, email), '/api/mi-comercio')).status, email).toBe(403);
    }
  });
});

describe('detalle', () => {
  it('trae la zona con su próxima entrega, la cuenta y las estadísticas', async () => {
    const id = await comercioPorNombre('Kiosco Don Pepe');
    const d = (await api.get(admin, `/api/comercios/${id}`)).body;
    expect(d.zonaDetalle).toMatchObject({ nombre: 'Capital · Centro', diasEntrega: [1, 3, 5] });
    expect(d.zonaDetalle.proximaEntrega).toBe(proximaFechaDeEntrega([1, 3, 5], hoyArgentina(new Date())));
    expect(d.cuenta).toMatchObject({ limiteCredito: '1500000.00' });
    expect(Number(d.cuenta.creditoDisponible)).toBeCloseTo(1_500_000 - Number(d.cuenta.saldo), 2);
    expect(d.cuenta.excedido).toBe(false);
    expect(d.estadisticas.pedidosEntregados).toBeGreaterThan(0);
    expect(Number(d.estadisticas.totalComprado)).toBeGreaterThan(0);
    expect(d.estadisticas.ultimoPedido).toEqual(expect.any(String));
    // Trae también cuál fue ese último pedido, para poder abrirlo.
    const ultimo = await e.pool.query('SELECT id FROM pedidos WHERE comercio_id = $1 ORDER BY creado_en DESC, id DESC LIMIT 1', [id]);
    expect(d.estadisticas.ultimoPedidoId).toBe(ultimo.rows[0].id);
  });

  it('el saldo coincide con el libro de cuenta corriente', async () => {
    const id = await comercioPorNombre('Maxikiosco Las Heras');
    const { rows } = await e.pool.query("SELECT COALESCE(SUM(CASE WHEN tipo = 'debito' THEN importe ELSE -importe END), 0) AS saldo FROM movimientos_cuenta WHERE comercio_id = $1", [id]);
    expect((await api.get(admin, `/api/comercios/${id}`)).body.cuenta.saldo).toBe(Number(rows[0].saldo).toFixed(2));
  });

  it('un comercio inexistente da 404', async () => {
    expect((await api.get(admin, '/api/comercios/999999')).status).toBe(404);
    expect((await api.get(admin, '/api/comercios/abc')).status).toBe(400);
  });
});

describe('alta de comercios', () => {
  it('crea el comercio y guarda el CUIT con guiones aunque se escriba sin ellos', async () => {
    const cuit = cuitNuevo('30');
    const res = await nuevoComercio({ nombre: '  Almacén Nuevo ', cuit: cuit.replace(/-/g, ''), condicionIva: 'responsable_inscripto', razonSocial: 'Almacén Nuevo S.R.L.', direccion: 'Calle 1 123', telefono: '+54 264 4123-456', email: 'COMPRAS@Nuevo.com', contacto: 'Ana', zonaId: await zonaId('Rivadavia'), limiteCredito: '1.234.567,5'.replace(/\./g, '').replace(',', '.') });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Almacén Nuevo', cuit, condicionIva: 'responsable_inscripto', email: 'compras@nuevo.com', zona: { nombre: 'Rivadavia' }, activo: true });
    expect(res.body.cuenta).toMatchObject({ saldo: '0.00', limiteCredito: '1234567.50', creditoDisponible: '1234567.50' });
    expect(res.body.estadisticas).toMatchObject({ pedidosEntregados: 0, pedidosAbiertos: 0, ultimoPedido: null, ultimoPedidoId: null });
  });

  it('si no se indica el límite, el comercio nuevo arranca solo contado; con null, sin tope', async () => {
    const sinIndicar = await api.post(admin, '/api/comercios', { nombre: 'Sin límite indicado', condicionIva: 'consumidor_final' });
    expect(sinIndicar.body.cuenta).toMatchObject({ limiteCredito: '0.00', creditoDisponible: '0.00' });
    const sinTope = await nuevoComercio({ limiteCredito: null });
    expect(sinTope.body.cuenta).toMatchObject({ limiteCredito: null, creditoDisponible: null, excedido: false });
  });

  it('el consumidor final puede no tener CUIT; las demás condiciones lo exigen', async () => {
    expect((await api.post(admin, '/api/comercios', { nombre: 'Consumidor Final', condicionIva: 'consumidor_final' })).status).toBe(201);
    for (const condicionIva of ['monotributo', 'responsable_inscripto', 'exento']) {
      const res = await api.post(admin, '/api/comercios', { nombre: 'Sin CUIT', condicionIva });
      expect(res.status).toBe(400);
      expect(res.body.error.detalles).toEqual([{ campo: 'cuit', mensaje: 'El CUIT es obligatorio para esta condición frente al IVA' }]);
    }
  });

  it('valida el CUIT (formato y dígito verificador), el email, el teléfono, el límite y los largos', async () => {
    const cuitMalo = await nuevoComercio({ cuit: '20-12345678-0' });
    expect(cuitMalo.status).toBe(400);
    expect(cuitMalo.body.error.detalles[0]).toMatchObject({ campo: 'cuit' });
    expect((await nuevoComercio({ cuit: '1234' })).status).toBe(400);
    expect((await nuevoComercio({ email: 'no-es-email' })).status).toBe(400);
    expect((await nuevoComercio({ telefono: 'llamar a Juan' })).status).toBe(400);
    expect((await nuevoComercio({ limiteCredito: '-100' })).status).toBe(400);
    expect((await nuevoComercio({ limiteCredito: 'mucho' })).status).toBe(400);
    expect((await nuevoComercio({ limiteCredito: '10,999' })).status).toBe(400);
    expect((await nuevoComercio({ nombre: 'x' })).status).toBe(400);
    expect((await nuevoComercio({ condicionIva: 'cualquiera' })).status).toBe(400);
  });

  it('no permite repetir el CUIT dentro de la distribuidora', async () => {
    const cuit = cuitNuevo();
    expect((await nuevoComercio({ cuit })).status).toBe(201);
    const dup = await nuevoComercio({ cuit });
    expect(dup.status).toBe(409);
    expect(dup.body.error.codigo).toBe('CUIT_EN_USO');
  });

  it('rechaza una zona que no existe o que es de otra distribuidora', async () => {
    expect((await nuevoComercio({ zonaId: 999999 })).status).toBe(400);
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra D') RETURNING id");
    const zonaAjena = (await e.pool.query("INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, 'Z ajena', '{1}') RETURNING id", [rows[0].id])).rows[0].id;
    const res = await nuevoComercio({ zonaId: zonaAjena });
    expect(res.status).toBe(400);
    expect(res.body.error.detalles[0]).toMatchObject({ campo: 'zonaId' });
  });

  it('deja constancia en la auditoría', async () => {
    const c = (await nuevoComercio()).body;
    const { rows } = await e.pool.query("SELECT usuario_id, datos FROM auditoria WHERE accion = 'comercio.crear' AND entidad_id = $1", [c.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ usuario_id: admin.usuarioId, datos: { limiteCredito: '500000' } });
  });
});

describe('edición de comercios', () => {
  it('edita datos y deja el rastro del cambio de límite de crédito (antes y después)', async () => {
    const c = (await nuevoComercio({ limiteCredito: '500000' })).body;
    const res = await api.patch(admin, `/api/comercios/${c.id}`, { nombre: 'Nombre editado', direccion: 'Otra 456', limiteCredito: '750000.5', zonaId: await zonaId('Rawson') });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Nombre editado', direccion: 'Otra 456', zona: { nombre: 'Rawson' } });
    expect(res.body.cuenta.limiteCredito).toBe('750000.50');
    const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'comercio.cambio_limite' AND entidad_id = $1", [c.id]);
    expect(rows[0].datos.cambios.limiteCredito).toEqual({ antes: '500000.00', despues: '750000.5' });
  });

  it('puede pasar de crédito a solo contado, y a sin tope, y volver', async () => {
    const c = (await nuevoComercio({ limiteCredito: '500000' })).body;
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { limiteCredito: '0' })).body.cuenta.limiteCredito).toBe('0.00');
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { limiteCredito: null })).body.cuenta.limiteCredito).toBeNull();
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { limiteCredito: '100' })).body.cuenta.limiteCredito).toBe('100.00');
  });

  it('mantiene coherentes la condición frente al IVA y el CUIT', async () => {
    const c = (await nuevoComercio({ condicionIva: 'consumidor_final', cuit: null })).body;
    // Pasar a monotributo sin CUIT no se puede…
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { condicionIva: 'monotributo' })).status).toBe(400);
    // …pero sí indicando el CUIT en el mismo cambio.
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { condicionIva: 'monotributo', cuit: cuitNuevo() })).status).toBe(200);
    // Y no se puede borrar el CUIT de un monotributista.
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { cuit: null })).status).toBe(400);
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { cuit: '' })).status).toBe(400);
  });

  it('rechaza campos desconocidos, cambios vacíos y comercios ajenos o inexistentes', async () => {
    const c = (await nuevoComercio()).body;
    for (const cuerpo of [{}, { saldo: 0 }, { distribuidoraId: 2 }, { creadoEn: '2020-01-01' }]) {
      expect((await api.patch(admin, `/api/comercios/${c.id}`, cuerpo)).status).toBe(400);
    }
    expect((await api.patch(admin, '/api/comercios/999999', { nombre: 'Nadie Aquí' })).status).toBe(404);
  });

  it('un cambio que no modifica nada no deja rastro', async () => {
    const c = (await nuevoComercio({ limiteCredito: '500000' })).body;
    await api.patch(admin, `/api/comercios/${c.id}`, { limiteCredito: '500000.00', nombre: c.nombre });
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion LIKE 'comercio.%' AND entidad_id = $1 AND accion <> 'comercio.crear'", [c.id]);
    expect(rows).toHaveLength(0);
  });
});

describe('baja de comercios', () => {
  it('no se puede dar de baja con pedidos en curso', async () => {
    const c = (await nuevoComercio()).body;
    await e.pool.query("INSERT INTO pedidos (distribuidora_id, comercio_id, estado) VALUES ((SELECT distribuidora_id FROM comercios WHERE id = $1), $1, 'confirmado')", [c.id]);
    const res = await api.patch(admin, `/api/comercios/${c.id}`, { activo: false });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('COMERCIO_CON_PEDIDOS_ABIERTOS');
    expect(res.body.error.mensaje).toContain('1 pedido en curso');
    expect((await api.get(admin, `/api/comercios/${c.id}`)).body.activo).toBe(true);
  });

  it('al dar de baja se desactivan sus usuarios y se cierran sus sesiones; al reactivar no se reactivan solos', async () => {
    const c = (await nuevoComercio()).body;
    const email = `usuario.baja.${++n}@comercios.test`;
    await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: c.id });
    const sesion = await iniciarSesion(e.app, email);

    const baja = await api.patch(admin, `/api/comercios/${c.id}`, { activo: false });
    expect(baja.status).toBe(200);
    expect(baja.body.activo).toBe(false);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(401);
    expect((await api.get(admin, '/api/comercios?estado=inactivos&limite=100')).body.datos.map((x: { id: number }) => x.id)).toContain(c.id);
    expect((await api.get(admin, '/api/comercios?limite=100')).body.datos.map((x: { id: number }) => x.id)).not.toContain(c.id);

    const alta = await api.patch(admin, `/api/comercios/${c.id}`, { activo: true });
    expect(alta.body.activo).toBe(true);
    expect(alta.body.usuarios.every((u: { activo: boolean }) => !u.activo)).toBe(true);
    const { rows } = await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'comercio' AND entidad_id = $1 AND accion LIKE 'comercio.%activar' ORDER BY id", [c.id]);
    expect(rows.map((r) => r.accion)).toEqual(['comercio.desactivar', 'comercio.activar']);
  });

  it('con pedidos ya entregados o cancelados sí se puede dar de baja', async () => {
    const c = (await nuevoComercio()).body;
    for (const estado of ['entregado', 'cancelado']) {
      await e.pool.query('INSERT INTO pedidos (distribuidora_id, comercio_id, estado) VALUES ((SELECT distribuidora_id FROM comercios WHERE id = $1), $1, $2)', [c.id, estado]);
    }
    expect((await api.patch(admin, `/api/comercios/${c.id}`, { activo: false })).status).toBe(200);
  });
});

describe('aislamiento entre distribuidoras', () => {
  it('un administrador no ve ni modifica comercios de otra distribuidora', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Distribuidora C') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.c@comercios.test', rol: 'admin', distribuidoraId: Number(rows[0].id) });
    const adminC = await iniciarSesion(e.app, 'admin.c@comercios.test');
    const cuitCompartido = cuitNuevo();
    const propio = (await api.post(adminC, '/api/comercios', { nombre: 'Comercio de C', condicionIva: 'monotributo', cuit: cuitCompartido })).body;

    expect((await api.get(adminC, '/api/comercios')).body.total).toBe(1);
    expect((await api.get(admin, '/api/comercios?buscar=Comercio de C')).body.total).toBe(0);
    expect((await api.get(admin, `/api/comercios/${propio.id}`)).status).toBe(404);
    expect((await api.patch(admin, `/api/comercios/${propio.id}`, { nombre: 'Robado' })).status).toBe(404);
    const ajeno = await comercioPorNombre('Kiosco Don Pepe');
    expect((await api.get(adminC, `/api/comercios/${ajeno}`)).status).toBe(404);
    expect((await api.patch(adminC, `/api/comercios/${ajeno}`, { limiteCredito: null })).status).toBe(404);

    // El mismo CUIT en dos distribuidoras distintas es válido (la regla es por distribuidora).
    expect((await nuevoComercio({ cuit: cuitCompartido })).status).toBe(201);
  });
});
