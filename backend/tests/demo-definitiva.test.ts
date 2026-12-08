import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app.js';
import { COMERCIOS_DEMO, ETIQUETAS_DEMO, PRODUCTOS_DEMO, ZONAS_DEMO, reiniciarConDemoDefinitiva, type ResumenDemoDefinitiva } from '../src/db/demos/demo-definitiva.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { conToken, prepararBaseVacia } from './ayudantes.js';

const PASSWORD_DEMO = 'DemoDefinitiva2026';
let pool: Pool;
let app: ReturnType<typeof crearApp>;
let resumen: ResumenDemoDefinitiva;

beforeAll(async () => {
  const url = await prepararBaseVacia();
  resumen = await reiniciarConDemoDefinitiva(url, { password: PASSWORD_DEMO, dueno: { nombre: 'Dueño de prueba', email: 'dueno@surtidoapp.test', password: 'ClaveDelDueno2026' } });
  pool = crearPool(url);
  app = crearApp({ pool, corsOrigin: 'http://localhost:5173', directorioFrontend: null });
}, 120_000);
afterAll(async () => {
  await pool.end();
});

describe('demostración definitiva', () => {
  it('tiene siete zonas del Gran San Juan con comercios reales (con ubicación dentro de la provincia) y datos de contacto ficticios', async () => {
    expect(ZONAS_DEMO.map((z) => z.nombre)).toEqual(['Capital', 'Rivadavia', 'Santa Lucía', 'Albardón', 'Rawson', 'Chimbas', 'Pocito']);
    const { rows } = await pool.query<{ nombre: string; zona: string; latitud: number; longitud: number; direccion: string; telefono: string; cuit: string | null; email: string }>(
      'SELECT c.nombre, z.nombre AS zona, c.latitud::float AS latitud, c.longitud::float AS longitud, c.direccion, c.telefono, c.cuit, c.email FROM comercios c JOIN zonas z ON z.id = c.zona_id',
    );
    expect(rows).toHaveLength(24);
    // Todos dentro del Gran San Juan, y ninguno repetido.
    for (const r of rows) {
      expect(r.latitud, `${r.nombre}: latitud`).toBeGreaterThan(-31.8);
      expect(r.latitud, `${r.nombre}: latitud`).toBeLessThan(-31.4);
      expect(r.longitud, `${r.nombre}: longitud`).toBeGreaterThan(-68.7);
      expect(r.longitud, `${r.nombre}: longitud`).toBeLessThan(-68.4);
      expect(r.direccion, r.nombre).toContain(r.zona);
    }
    expect(new Set(rows.map((r) => r.nombre)).size).toBe(24);
    expect(new Set(rows.map((r) => `${r.latitud},${r.longitud}`)).size).toBe(24);
    // Cada zona tiene al menos dos comercios y las siete están representadas.
    const porZona = new Map<string, number>();
    for (const r of rows) porZona.set(r.zona, (porZona.get(r.zona) ?? 0) + 1);
    expect(porZona.size).toBe(7);
    expect([...porZona.values()].every((n) => n >= 3)).toBe(true);
    // Lo personal es ficticio: teléfonos que no existen, CUIT con ceros y correos de ejemplo.
    for (const r of rows) {
      expect(r.telefono, r.nombre).toMatch(/^264 000-01\d\d$/);
      expect(r.email, r.nombre).toMatch(/@example\.com$/);
      if (r.cuit) expect(r.cuit, r.nombre).toMatch(/^(20|30)-0000\d{4}-\d$/);
    }
  });

  it('el catálogo tiene productos reales con precio, IVA y alertas de stock en los que están por debajo del mínimo', async () => {
    expect(PRODUCTOS_DEMO.length).toBe(resumen.productos);
    const { rows } = await pool.query<{ codigo: string; precio: number; stock: number; stock_minimo: number }>('SELECT codigo, precio::float AS precio, stock, stock_minimo FROM productos');
    expect(rows).toHaveLength(PRODUCTOS_DEMO.length);
    for (const r of rows) expect(r.precio).toBeGreaterThan(0);
    const bajos = rows.filter((r) => r.stock <= r.stock_minimo).map((r) => r.codigo).sort();
    expect(bajos).toEqual(['BRA-750', 'CAF-DOL', 'ORE-117', 'PRI-124']);
  });

  it('tiene tres meses de ventas entregadas y cobradas, con deudas en plazo y tres comercios con deuda vencida', async () => {
    expect(resumen.entregados).toBeGreaterThan(150);
    const meses = await pool.query("SELECT COUNT(DISTINCT to_char(creado_en, 'YYYY-MM'))::int AS n FROM pedidos WHERE estado = 'entregado'");
    expect(meses.rows[0].n).toBeGreaterThanOrEqual(3);
    const vencidos = await pool.query<{ nombre: string }>('SELECT c.nombre FROM saldos_comercio s JOIN comercios c ON c.id = s.comercio_id WHERE s.vencido > 0 ORDER BY 1');
    expect(vencidos.rows.map((r) => r.nombre)).toEqual(COMERCIOS_DEMO.filter((c) => c.perfil === 'vencido').map((c) => c.nombre).sort());
    const enPlazo = await pool.query("SELECT COUNT(*)::int AS n FROM saldos_comercio WHERE saldo > 0 AND vencido = 0");
    expect(enPlazo.rows[0].n).toBeGreaterThanOrEqual(5);
  });

  it('deja pedidos para repartir hoy en todas las zonas (dos atrasados) y otros en cada estado del circuito', async () => {
    expect(resumen.pedidosParaRepartir).toBe(11);
    const estados = await pool.query<{ estado: string; n: number }>('SELECT estado, COUNT(*)::int AS n FROM pedidos WHERE estado <> \'entregado\' GROUP BY estado');
    const por = Object.fromEntries(estados.rows.map((r) => [r.estado, r.n]));
    expect(por).toEqual({ preparado: 11, confirmado: 2, pendiente: 2, revisar: 2, cancelado: 1 });
    const zonas = await pool.query<{ zona: string }>("SELECT DISTINCT z.nombre AS zona FROM pedidos p JOIN comercios c ON c.id = p.comercio_id JOIN zonas z ON z.id = c.zona_id WHERE p.estado = 'preparado'");
    expect(zonas.rows.map((r) => r.zona).sort()).toEqual(['Albardón', 'Capital', 'Chimbas', 'Pocito', 'Rawson', 'Rivadavia', 'Santa Lucía']);
    const atrasados = await pool.query("SELECT COUNT(*)::int AS n FROM pedidos WHERE estado = 'preparado' AND fecha_entrega < (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date");
    expect(atrasados.rows[0].n).toBe(2);
    const motivos = await pool.query<{ motivo: string }>("SELECT i.motivo FROM pedido_incidencias i JOIN pedidos p ON p.id = i.pedido_id WHERE p.estado = 'revisar' AND NOT i.resuelta ORDER BY 1");
    expect(motivos.rows.map((r) => r.motivo)).toEqual(['deuda_vencida', 'limite_credito']);
  });

  it('el stock cuenta una historia coherente: casi todo rota normal, unos pocos productos están de más (baja rotación) y las alertas son las de siempre', async () => {
    const entrar = await request(app).post('/api/auth/login').send({ email: 'admin@marquez.test', password: PASSWORD_DEMO });
    const res = await request(app).get('/api/stock/existencias?limite=100').set(conToken(entrar.body.accessToken));
    expect(res.status).toBe(200);
    const { resumen } = res.body;
    expect(resumen.productos).toBe(PRODUCTOS_DEMO.length);
    // Las alertas de stock bajo son las cuatro de siempre y no hay productos sin stock.
    expect(resumen).toMatchObject({ stockBajo: 4, sinStock: 0 });
    // Un grupito de productos tiene stock de más (para mostrar la baja rotación), pero no casi todos.
    expect(resumen.bajaRotacion).toBeGreaterThanOrEqual(4);
    expect(resumen.bajaRotacion).toBeLessThanOrEqual(10);
    const sobrestockeados = res.body.datos.filter((d: { rotacion: string; stock: number }) => d.rotacion === 'baja' && d.stock > 0);
    expect(sobrestockeados.length).toBe(resumen.bajaRotacion);
    // El resto rota con normalidad: alcanza entre 15 y 60 días.
    for (const d of res.body.datos.filter((x: { rotacion: string; sinStock: boolean; bajoMinimo: boolean }) => x.rotacion === 'normal' && !x.bajoMinimo)) {
      expect(d.diasDeCobertura, d.nombre).toBeLessThanOrEqual(60);
    }
  });

  it('tiene etiquetas (marcas, grupos y usos) con sus productos, para armar promociones', async () => {
    expect(resumen.etiquetas).toBe(ETIQUETAS_DEMO.length);
    const { rows } = await pool.query<{ nombre: string; n: number }>(
      'SELECT e.nombre, COUNT(pe.producto_id)::int AS n FROM etiquetas e JOIN producto_etiquetas pe ON pe.etiqueta_id = e.id GROUP BY e.nombre',
    );
    expect(Object.fromEntries(rows.map((r) => [r.nombre, r.n]))).toEqual(Object.fromEntries(ETIQUETAS_DEMO.map(([nombre, codigos]) => [nombre, codigos.length])));
    // Todos los códigos de las etiquetas existen en el catálogo y cada producto tiene al menos una etiqueta.
    const codigos = new Set(PRODUCTOS_DEMO.map((p) => p[0]));
    for (const [nombre, lista] of ETIQUETAS_DEMO) for (const codigo of lista) expect(codigos.has(codigo), `${nombre}: ${codigo}`).toBe(true);
    const sin = await pool.query("SELECT p.codigo FROM productos p WHERE NOT EXISTS (SELECT 1 FROM producto_etiquetas pe WHERE pe.producto_id = p.id)");
    expect(sin.rows).toEqual([]);
  });

  it('los productos usan la ilustración que arma la app (la demo no trae fotos de marcas)', async () => {
    const { rows } = await pool.query('SELECT codigo FROM productos WHERE imagen_url IS NOT NULL');
    expect(rows).toEqual([]);
  });

  it('el repartidor tiene cobros en efectivo a su nombre, para ver en «Mis cobros»', async () => {
    const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM pagos p JOIN usuarios u ON u.id = p.usuario_id WHERE u.email = 'repartidor@marquez.test' AND p.medio = 'efectivo'");
    expect(rows[0]!.n).toBeGreaterThan(0);
  });

  it('tiene tres comercios que dejaron de pedir (pedían seguido y hace semanas que no piden), para el asistente', async () => {
    const { rows } = await pool.query(`SELECT c.nombre, COUNT(*)::int AS n, (CURRENT_DATE - MAX(p.creado_en)::date) AS dias
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id WHERE p.estado <> 'cancelado' GROUP BY c.id HAVING COUNT(*) >= 3 AND (CURRENT_DATE - MAX(p.creado_en)::date) >= 20`);
    expect(rows.map((r) => r.nombre).sort()).toEqual(COMERCIOS_DEMO.filter((c) => c.perfil === 'inactivo').map((c) => c.nombre).sort());
    expect(rows).toHaveLength(3);
  });

  it('tiene ofertas para mostrar: nueve vigentes (tres de ellas en una promoción de varios productos), una programada y una vencida, con precios de oferta menores al normal', async () => {
    expect(resumen.ofertas).toBe(11);
    const { rows } = await pool.query<{ estado: string; n: number }>(
      `SELECT CASE WHEN pr.hasta < (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date THEN 'vencida'
                    WHEN pr.desde > (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date THEN 'programada' ELSE 'vigente' END AS estado, COUNT(*)::int AS n
       FROM promociones pr GROUP BY 1`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.estado, r.n]))).toEqual({ vigente: 9, programada: 1, vencida: 1 });
    const lotes = await pool.query<{ titulo: string; n: number }>('SELECT titulo, COUNT(*)::int AS n FROM promociones WHERE lote IS NOT NULL GROUP BY lote, titulo');
    expect(lotes.rows).toEqual([{ titulo: 'Semana de las gaseosas', n: 3 }]);
    const mal = await pool.query('SELECT 1 FROM promociones pr JOIN productos p ON p.id = pr.producto_id WHERE pr.precio_promocional >= p.precio');
    expect(mal.rowCount).toBe(0);
  });

  it('la distribuidora está al día con el servicio: sin cuotas vencidas', async () => {
    const vencidas = await pool.query("SELECT COUNT(*)::int AS n FROM cobros_plataforma WHERE estado = 'pendiente' AND fecha_vencimiento < CURRENT_DATE");
    expect(vencidas.rows[0].n).toBe(0);
    const pagadas = await pool.query("SELECT COUNT(*)::int AS n FROM cobros_plataforma WHERE estado = 'pagado'");
    expect(pagadas.rows[0].n).toBeGreaterThanOrEqual(3);
  });

  it('los usuarios de ejemplo pueden ingresar y el repartidor ve lo que tiene para llevar hoy', async () => {
    const entrar = async (email: string) => request(app).post('/api/auth/login').send({ email, password: PASSWORD_DEMO });
    for (const email of ['admin@marquez.test', 'administrativo@marquez.test', 'vendedor@marquez.test', 'deposito@marquez.test', 'repartidor@marquez.test', 'maxikiosco.el.parral@example.com']) {
      expect((await entrar(email)).status, email).toBe(200);
    }
    const repartidor = await entrar('repartidor@marquez.test');
    const hoy = (await pool.query("SELECT (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date::text AS f")).rows[0].f as string;
    const dia = await request(app).get(`/api/reparto/dia?fecha=${hoy}`).set(conToken(repartidor.body.accessToken as string));
    expect(dia.status).toBe(200);
    expect(dia.body.paradas.filter((p: { estado: string }) => p.estado === 'preparado')).toHaveLength(11);
    expect(dia.body.salida).not.toBeNull();
    expect(COMERCIOS_DEMO).toHaveLength(24);
  });
});
