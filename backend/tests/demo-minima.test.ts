import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app.js';
import { reiniciarConDemoMinima, reinicioYaHecho, registrarReinicio } from '../src/db/demos/demo-minima.js';
import { cargarEjemplosDeReparto } from '../src/db/demos/ejemplos-reparto.js';
import { migrar } from '../src/db/migrar.js';
import { asegurarPlataforma } from '../src/db/plataforma.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { sembrar } from '../src/db/seed/sembrar.js';
import { conToken, prepararBaseVacia } from './ayudantes.js';

const PASSWORD_DUENO = 'ClaveDelDueno2026';
const PASSWORD_DEMO = 'DemoMinima2026';
let url: string;
let pool: Pool;
let app: ReturnType<typeof crearApp>;

beforeAll(async () => {
  // Una base con muchísimos datos (la demostración grande) y un dueño con su contraseña propia.
  url = await prepararBaseVacia();
  await migrar(url);
  const previa = crearPool(url);
  await sembrar(previa, { diasDeHistoria: 20 });
  await asegurarPlataforma(previa, { nombre: 'Dueño de prueba', email: 'dueno@surtidoapp.test', password: PASSWORD_DUENO });
  await previa.query("UPDATE usuarios SET debe_cambiar_password = FALSE WHERE rol = 'dueno'");
  await previa.end();

  await reiniciarConDemoMinima(url, { password: PASSWORD_DEMO });
  pool = crearPool(url);
  app = crearApp({ pool, corsOrigin: 'http://localhost:5173', directorioFrontend: null });
});
afterAll(async () => {
  await pool.end();
});

const entrar = async (email: string, password: string) => {
  const r = await request(app).post('/api/auth/login').send({ email, password });
  return { estado: r.status, token: r.body.accessToken as string, rol: r.body.usuario?.rol as string | undefined };
};

describe('demostración mínima', () => {
  it('borra todo lo anterior y deja solo el dueño, una distribuidora, su personal (uno por rol) y dos comercios', async () => {
    const { rows: dists } = await pool.query('SELECT nombre, es_plataforma FROM distribuidoras ORDER BY id');
    expect(dists.map((d) => d.nombre)).toEqual(['SurtidoAPP', 'Distribuidora Marquez']);
    const { rows: usuarios } = await pool.query('SELECT rol, email::text AS email FROM usuarios ORDER BY id');
    expect(usuarios.map((u) => u.rol)).toEqual(['dueno', 'admin', 'vendedor', 'administrativo', 'deposito', 'repartidor', 'comercio', 'comercio']);
    const cuentas = await pool.query('SELECT (SELECT COUNT(*) FROM productos) AS productos, (SELECT COUNT(*) FROM comercios) AS comercios, (SELECT COUNT(*) FROM pedidos) AS pedidos, (SELECT COUNT(*) FROM facturas) AS facturas, (SELECT COUNT(*) FROM pagos) AS pagos');
    expect(cuentas.rows[0]).toEqual({ productos: '8', comercios: '2', pedidos: '3', facturas: '0', pagos: '0' });
  });

  it('tiene tres ventas entregadas en días distintos, con su deuda en la cuenta corriente', async () => {
    const { rows } = await pool.query("SELECT estado, fecha_entrega::text AS dia FROM pedidos ORDER BY id");
    expect(rows.map((r) => r.estado)).toEqual(['entregado', 'entregado', 'entregado']);
    expect(new Set(rows.map((r) => r.dia)).size).toBe(3);
    const { rows: deudas } = await pool.query("SELECT COUNT(DISTINCT (creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) AS dias FROM movimientos_cuenta WHERE tipo = 'debito'");
    expect(Number(deudas[0].dias)).toBe(3);
    const admin = await entrar('admin@marquez.test', PASSWORD_DEMO);
    const resumen = await request(app).get('/api/reportes/resumen').set(conToken(admin.token));
    expect(resumen.status).toBe(200);
  });

  it('conserva al dueño con su contraseña de siempre y no le pide cambiarla', async () => {
    const dueno = await entrar('dueno@surtidoapp.test', PASSWORD_DUENO);
    expect(dueno).toMatchObject({ estado: 200, rol: 'dueno' });
    const resumen = await request(app).get('/api/plataforma/distribuidoras').set(conToken(dueno.token));
    expect(resumen.status).toBe(200);
    expect(resumen.body.map((d: { nombre: string }) => d.nombre)).toEqual(['Distribuidora Marquez']);
  });

  it('los usuarios de ejemplo entran con la contraseña indicada', async () => {
    for (const [email, rol] of [['admin@marquez.test', 'admin'], ['vendedor@marquez.test', 'vendedor'], ['repartidor@marquez.test', 'repartidor'], ['kiosco.don.pepe@example.com', 'comercio'], ['kiosco.la.esquina@example.com', 'comercio']] as const) {
      expect(await entrar(email, PASSWORD_DEMO), email).toMatchObject({ estado: 200, rol });
    }
  });

  it('el stock quedó con sus movimientos, y un producto bajo el mínimo muestra una alerta', async () => {
    const { rows } = await pool.query("SELECT COUNT(*) AS n FROM movimientos_stock WHERE motivo = 'Stock inicial'");
    expect(Number(rows[0].n)).toBe(8);
    const admin = await entrar('admin@marquez.test', PASSWORD_DEMO);
    const alertas = await request(app).get('/api/stock/alertas').set(conToken(admin.token));
    expect(alertas.body.datos.map((a: { nombre: string }) => a.nombre)).toEqual(['Alfajor Guaymallén x 24']);
  });

  it('el comercio que es responsable inscripto recibe factura A y el consumidor final B (tipo previsto)', async () => {
    const { rows } = await pool.query("SELECT nombre, condicion_iva, cuit FROM comercios ORDER BY id");
    expect(rows.map((r) => [r.nombre, r.condicion_iva, r.cuit === null])).toEqual([['Kiosco Don Pepe', 'responsable_inscripto', false], ['Kiosco La Esquina', 'consumidor_final', true]]);
  });

  it('un pedido hecho sobre la demostración mínima se puede confirmar de punta a punta', async () => {
    const comercio = await entrar('kiosco.don.pepe@example.com', PASSWORD_DEMO);
    const admin = await entrar('admin@marquez.test', PASSWORD_DEMO);
    const { rows } = await pool.query("SELECT id FROM productos WHERE codigo = 'YER-001'");
    const pedido = await request(app).post('/api/pedidos').set(conToken(comercio.token)).send({ lineas: [{ productoId: rows[0].id, cantidad: 2 }] });
    expect(pedido.status).toBe(201);
    const confirmado = await request(app).post(`/api/pedidos/${pedido.body.id}/confirmar`).set(conToken(admin.token));
    expect(confirmado.body.confirmado).toBe(true);
  });

  it('los ejemplos de reparto se suman sin borrar nada, con pedidos en distintos estados y comercios que no se duplican', async () => {
    const antes = Number((await pool.query('SELECT COUNT(*) AS n FROM pedidos')).rows[0].n);
    const r = await cargarEjemplosDeReparto(url, PASSWORD_DEMO);
    expect(r.comercios).toBe(9);
    expect(r.pedidos).toMatchObject({ preparado: 9, entregado: 1, pendiente: 1, confirmado: 1, revisar: 1 });
    expect(Number((await pool.query('SELECT COUNT(*) AS n FROM pedidos')).rows[0].n)).toBe(antes + 13);
    // La demostración original sigue ahí, y los comercios nuevos están ubicados (menos uno, a propósito).
    const { rows } = await pool.query("SELECT COUNT(*) FILTER (WHERE latitud IS NULL) AS sin_ubicar, COUNT(*) AS total FROM comercios WHERE activo");
    expect(rows[0]).toEqual({ sin_ubicar: '1', total: '11' });
    const admin = await entrar('admin@marquez.test', PASSWORD_DEMO);
    expect(admin.estado).toBe(200);
    const repartidor = await entrar('repartidor@marquez.test', PASSWORD_DEMO);
    const dia = await request(app).get(`/api/reparto/dia?fecha=${new Date().toISOString().slice(0, 10)}`).set(conToken(repartidor.token));
    expect(dia.status).toBe(200);
    expect(dia.body.paradas.filter((p: { estado: string }) => p.estado === 'preparado').length).toBeGreaterThanOrEqual(9);
    // Repetirlo suma pedidos pero no comercios.
    await cargarEjemplosDeReparto(url, PASSWORD_DEMO);
    expect(Number((await pool.query('SELECT COUNT(*) AS n FROM comercios')).rows[0].n)).toBe(11);
  });

  it('un reinicio pedido por variable de entorno se hace una sola vez por valor', async () => {
    expect(await reinicioYaHecho(url, 'reinicio-1')).toBe(false);
    await registrarReinicio(url, 'reinicio-1');
    expect(await reinicioYaHecho(url, 'reinicio-1')).toBe(true);
    expect(await reinicioYaHecho(url, 'reinicio-2')).toBe(false);
  });

  it('si ya hay un dueño, se conserva aunque se indiquen los datos de otro', async () => {
    // La base ya tiene dueño: se conserva aunque se pidan otros datos.
    const r = await reiniciarConDemoMinima(url, { password: PASSWORD_DEMO, dueno: { nombre: 'Otro', email: 'otro@surtidoapp.test', password: 'OtraClave2026' } });
    expect(r.dueno).toBe('dueno@surtidoapp.test');
  });
});
