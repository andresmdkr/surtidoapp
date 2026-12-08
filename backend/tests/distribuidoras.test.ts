import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearDistribuidora } from '../src/db/nueva-distribuidora.js';
import { conToken, crearEntorno, PASSWORD_DE_PRUEBA, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let nueva: Awaited<ReturnType<typeof crearDistribuidora>>;
let admin1: SesionDePrueba;
let admin2: SesionDePrueba;

const get = (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token));
const post = (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo);

/** Entra con la contraseña temporal y la cambia por una propia (el sistema lo exige la primera vez). */
async function ingresarYCambiar(email: string, temporal: string): Promise<SesionDePrueba> {
  const login = await request(e.app).post('/api/auth/login').send({ email, password: temporal });
  expect(login.status).toBe(200);
  expect(login.body.usuario.debeCambiarPassword).toBe(true);
  const cambio = await request(e.app).post('/api/auth/cambiar-password').set(conToken(login.body.accessToken)).set('Cookie', login.headers['set-cookie'] as unknown as string[]).send({ passwordActual: temporal, passwordNueva: PASSWORD_DE_PRUEBA });
  expect(cambio.status).toBe(200);
  return { token: cambio.body.accessToken, refresh: '', cookie: '', usuarioId: login.body.usuario.id };
}

beforeAll(async () => {
  e = await crearEntorno();
  nueva = await crearDistribuidora(e.pool, {
    nombre: 'Distribuidora Sur',
    razonSocial: 'Sur Distribuciones S.A.',
    cuit: '30712345671',
    condicionIva: 'responsable_inscripto',
    domicilio: 'Calle Falsa 123, Mendoza',
    puntoVenta: 2,
    admin: { nombre: 'Ana Pérez', email: 'Ana@DistribuidoraSur.test' },
  });
  admin1 = { ...(await ingresar('admin@marquez.test')), refresh: '', cookie: '' };
  admin2 = await ingresarYCambiar('ana@distribuidorasur.test', nueva.passwordTemporal);
});
afterAll(async () => {
  await e.cerrar();
});

async function ingresar(email: string): Promise<{ token: string; usuarioId: number }> {
  const r = await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA });
  return { token: r.body.accessToken, usuarioId: r.body.usuario.id };
}

describe('alta de una distribuidora nueva', () => {
  it('crea la distribuidora y su administrador, con contraseña temporal que obliga a cambiarla', async () => {
    expect(nueva.passwordTemporal).toMatch(/^[A-Za-z0-9]{12}$/);
    const { rows } = await e.pool.query('SELECT d.nombre, d.cuit, d.condicion_iva, d.punto_venta, d.ambiente_arca, d.plazo_pago_dias, u.rol, u.email::text AS email FROM distribuidoras d JOIN usuarios u ON u.distribuidora_id = d.id WHERE d.id = $1', [nueva.distribuidoraId]);
    expect(rows).toEqual([{ nombre: 'Distribuidora Sur', cuit: '30-71234567-1', condicion_iva: 'responsable_inscripto', punto_venta: 2, ambiente_arca: 'homologacion', plazo_pago_dias: 7, rol: 'admin', email: 'ana@distribuidorasur.test' }]);
    // Una alta recién hecha obliga a cambiar la contraseña temporal en el primer ingreso.
    const otra = await crearDistribuidora(e.pool, { nombre: 'Dist Recién Creada', admin: { nombre: 'Rita', email: 'rita@recien.test' } });
    const login = await request(e.app).post('/api/auth/login').send({ email: 'rita@recien.test', password: otra.passwordTemporal });
    expect(login.status).toBe(200);
    expect(login.body.usuario.debeCambiarPassword).toBe(true);
    expect((await request(e.app).get('/api/comercios').set(conToken(login.body.accessToken))).status).toBe(403); // hasta cambiarla no puede usar el sistema
    // La contraseña no se guarda en texto plano.
    const { rows: hash } = await e.pool.query('SELECT password_hash FROM usuarios WHERE id = $1', [nueva.adminId]);
    expect(hash[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(hash[0].password_hash).not.toContain(nueva.passwordTemporal);
  });

  it('deja una auditoría del alta', async () => {
    const { rows } = await e.pool.query("SELECT accion FROM auditoria WHERE distribuidora_id = $1", [nueva.distribuidoraId]);
    expect(rows.map((r) => r.accion)).toContain('distribuidora.crear');
  });

  it('el administrador nuevo arranca con todo vacío: no ve nada de la otra distribuidora', async () => {
    for (const ruta of ['/api/comercios', '/api/productos', '/api/pedidos', '/api/zonas']) {
      const res = await get(admin2, ruta);
      expect(res.status).toBe(200);
      const lista = Array.isArray(res.body) ? res.body : res.body.datos;
      expect(lista, ruta).toHaveLength(0);
    }
    expect((await get(admin2, '/api/reportes/resumen')).body).toMatchObject({ ventasMes: '0.00', pedidosMes: 0 });
    // Y la distribuidora original sigue viendo sus datos.
    expect((await get(admin1, '/api/comercios')).body.total).toBeGreaterThan(10);
  });

  it('lo que carga una distribuidora no aparece en la otra, y sus recursos se tratan como inexistentes (404)', async () => {
    const comercio = await post(admin2, '/api/comercios', { nombre: 'Kiosco del Sur', condicionIva: 'consumidor_final', limiteCredito: '100000' });
    expect(comercio.status).toBe(201);
    const producto = await post(admin2, '/api/productos', { nombre: 'Producto del Sur', precio: '1000', stockInicial: 10 });
    expect(producto.status).toBe(201);

    expect((await get(admin1, '/api/comercios?buscar=Kiosco del Sur')).body.datos).toHaveLength(0);
    expect((await get(admin1, '/api/productos?buscar=Producto del Sur')).body.datos).toHaveLength(0);
    expect((await get(admin1, `/api/comercios/${comercio.body.id}`)).status).toBe(404);
    expect((await get(admin2, `/api/productos/${producto.body.id}`)).status).toBe(200);
    // El administrador nuevo tampoco llega a recursos de la distribuidora original por su id.
    const idDeLaOtra = (await get(admin1, '/api/comercios?limite=1')).body.datos[0].id;
    expect((await get(admin2, `/api/comercios/${idDeLaOtra}`)).status).toBe(404);
  });

  it('cada distribuidora tiene su propia numeración de pedidos y de facturas', async () => {
    const comercio = (await get(admin2, '/api/comercios')).body.datos[0];
    await request(e.app).post('/api/usuarios').set(conToken(admin2.token)).send({ nombre: 'Kiosquero', email: 'kiosco@sur.test', rol: 'comercio', comercioId: comercio.id, password: PASSWORD_DE_PRUEBA });
    await e.pool.query("UPDATE usuarios SET debe_cambiar_password = FALSE WHERE email = 'kiosco@sur.test'");
    const kiosco = await ingresar('kiosco@sur.test');
    const producto = (await get(admin2, '/api/productos')).body.datos[0];
    const pedido = await post({ ...admin2, token: kiosco.token }, '/api/pedidos', { lineas: [{ productoId: producto.id, cantidad: 2 }] });
    expect(pedido.status).toBe(201);
    expect(pedido.body.numero).toBe(1); // la numeración de la otra distribuidora llega a miles
    expect((await post(admin2, `/api/pedidos/${pedido.body.id}/confirmar`)).body.confirmado).toBe(true);
    await post(admin2, `/api/pedidos/${pedido.body.id}/preparar`);
    await post(admin2, `/api/pedidos/${pedido.body.id}/entregar`);
    const factura = await post(admin2, `/api/pedidos/${pedido.body.id}/facturar`);
    expect(factura.status).toBe(201);
    expect(factura.body).toMatchObject({ tipo: 'B', numero: 1, puntoVenta: 2 });
  });
});

describe('validaciones del alta', () => {
  it('rechaza un email que ya existe (cada cuenta pertenece a una sola distribuidora), sin dejar nada a medias', async () => {
    const antes = Number((await e.pool.query('SELECT COUNT(*) AS n FROM distribuidoras')).rows[0].n);
    await expect(crearDistribuidora(e.pool, { nombre: 'Otra', admin: { nombre: 'Alguien', email: 'ADMIN@marquez.test' } })).rejects.toThrow(/Ya existe un usuario/);
    expect(Number((await e.pool.query('SELECT COUNT(*) AS n FROM distribuidoras')).rows[0].n)).toBe(antes);
  });

  it('rechaza datos inválidos', async () => {
    const admin = { nombre: 'Ana', email: 'nueva@otra.test' };
    await expect(crearDistribuidora(e.pool, { nombre: 'X', admin })).rejects.toThrow(/nombre/);
    await expect(crearDistribuidora(e.pool, { nombre: 'Distribuidora', cuit: '20-11111111-1', admin })).rejects.toThrow(/CUIT/);
    await expect(crearDistribuidora(e.pool, { nombre: 'Distribuidora', puntoVenta: 0, admin })).rejects.toThrow(/punto de venta/);
    await expect(crearDistribuidora(e.pool, { nombre: 'Distribuidora', admin: { nombre: 'Ana', email: 'no-es-email' } })).rejects.toThrow(/email/);
  });

  it('cada alta genera una contraseña temporal distinta', async () => {
    const a = await crearDistribuidora(e.pool, { nombre: 'Dist Uno', admin: { nombre: 'Uno', email: 'uno@dist.test' } });
    const b = await crearDistribuidora(e.pool, { nombre: 'Dist Dos', admin: { nombre: 'Dos', email: 'dos@dist.test' } });
    expect(a.passwordTemporal).not.toBe(b.passwordTemporal);
    expect(a.distribuidoraId).not.toBe(b.distribuidoraId);
  });
});
