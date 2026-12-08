import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoyArgentina, limitesDelMes } from '../src/dominio/fechas.js';
import { tablaACsv } from '../src/modulos/reportes/csv.js';
import type { Tabla } from '../src/modulos/reportes/reportes.servicio.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let dist: number;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let repartidor: SesionDePrueba;
let n = 0;

const get = (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token));
const post = (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo);

/** Mueve la fecha de una venta (el libro es inmutable: se salta el trigger solo dentro de la prueba). */
async function fecharVenta(pedidoId: number, fecha: string): Promise<void> {
  await e.pool.query('ALTER TABLE movimientos_cuenta DISABLE TRIGGER movimientos_cuenta_inmutable');
  await e.pool.query("UPDATE movimientos_cuenta SET creado_en = ($2::date + TIME '12:00') AT TIME ZONE 'America/Argentina/Buenos_Aires' WHERE pedido_id = $1", [pedidoId, fecha]);
  await e.pool.query('ALTER TABLE movimientos_cuenta ENABLE TRIGGER movimientos_cuenta_inmutable');
}

async function nuevoComercio(zona: number | null) {
  const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, zona_id, nombre, limite_credito) VALUES ($1, $2, $3, NULL) RETURNING id', [dist, zona, `Comercio de reportes ${++n}`]);
  const email = `reportes${n}@example.com`;
  await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: rows[0].id, distribuidoraId: dist });
  return { id: rows[0].id as number, sesion: await iniciarSesion(e.app, email) };
}
async function nuevoProducto(nombre: string, precio: number, stock = 1000): Promise<number> {
  const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, codigo, precio, alicuota_iva, stock) VALUES ($1, $2, $3, $4, 21, $5) RETURNING id', [dist, nombre, `RP-${++n}`, precio, stock]);
  return rows[0].id;
}
/** Un pedido entregado (o hasta el estado que se pida) con las líneas indicadas. */
async function pedido(c: { sesion: SesionDePrueba }, lineas: { productoId: number; cantidad: number }[], hasta: 'entregado' | 'pendiente' | 'cancelado' = 'entregado'): Promise<number> {
  const id = (await post(c.sesion, '/api/pedidos', { lineas })).body.id as number;
  if (hasta === 'cancelado') await post(c.sesion, `/api/pedidos/${id}/cancelar`);
  if (hasta === 'entregado') {
    await post(admin, `/api/pedidos/${id}/confirmar`);
    await post(admin, `/api/pedidos/${id}/preparar`);
    await post(admin, `/api/pedidos/${id}/entregar`);
  }
  return id;
}
const tabla = async (nombre: string, query = ''): Promise<Tabla> => (await get(admin, `/api/reportes/${nombre}${query}`)).body;
const sumaFilas = (t: Tabla, clave: string): number => t.filas.reduce((s, f) => s + Number(f[clave]), 0);

beforeAll(async () => {
  e = await crearEntorno();
  // Distribuidora aparte y vacía: los números de la prueba son exactos y no dependen de los datos de ejemplo.
  const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre, cuit) VALUES ('Distribuidora de reportes', '30-71234567-1') RETURNING id");
  dist = rows[0].id;
  await insertarUsuario(e.pool, { email: 'admin.reportes@example.com', rol: 'admin', distribuidoraId: dist });
  await insertarUsuario(e.pool, { email: 'vendedor.reportes@example.com', rol: 'vendedor', distribuidoraId: dist });
  await insertarUsuario(e.pool, { email: 'repartidor.reportes@example.com', rol: 'repartidor', distribuidoraId: dist });
  admin = await iniciarSesion(e.app, 'admin.reportes@example.com');
  vendedor = await iniciarSesion(e.app, 'vendedor.reportes@example.com');
  repartidor = await iniciarSesion(e.app, 'repartidor.reportes@example.com');
});
afterAll(async () => {
  await e.cerrar();
});

describe('permisos', () => {
  it('administrador y vendedor ven los reportes; el repartidor y el comercio no', async () => {
    const c = await nuevoComercio(null);
    expect((await request(e.app).get('/api/reportes/resumen')).status).toBe(401);
    expect((await get(vendedor, '/api/reportes/resumen')).status).toBe(200);
    expect((await get(vendedor, '/api/reportes/ventas')).status).toBe(200);
    expect((await get(repartidor, '/api/reportes/resumen')).status).toBe(403);
    expect((await get(c.sesion, '/api/reportes/ventas')).status).toBe(403);
    expect((await get(admin, '/api/reportes/inexistente')).status).toBe(400);
  });
});

describe('datos de ventas', () => {
  const hoy = hoyArgentina(new Date());
  let zonaNorte: number;
  let zonaSur: number;

  beforeAll(async () => {
    zonaNorte = (await e.pool.query("INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, 'Zona Norte', '{1}') RETURNING id", [dist])).rows[0].id;
    zonaSur = (await e.pool.query("INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, 'Zona Sur', '{2}') RETURNING id", [dist])).rows[0].id;
    const yerba = await nuevoProducto('Yerba reportes', 1000);
    const arroz = await nuevoProducto('Arroz reportes', 500);
    const maliciosa = await nuevoProducto("=HYPERLINK(\"http://x.test\",\"clic\")", 100);
    const a = await nuevoComercio(zonaNorte);
    const b = await nuevoComercio(zonaSur);
    const c = await nuevoComercio(null);
    // Este mes: 3 ventas (3000 + 2500 + 1100 = 6600). Mes anterior: 1 venta de 2000. Una sin entregar y una cancelada (no cuentan).
    await pedido(a, [{ productoId: yerba, cantidad: 3 }]);
    await pedido(b, [{ productoId: yerba, cantidad: 2 }, { productoId: arroz, cantidad: 1 }]);
    await pedido(c, [{ productoId: maliciosa, cantidad: 11 }]);
    const vieja = await pedido(a, [{ productoId: yerba, cantidad: 2 }]);
    await fecharVenta(vieja, limitesDelMes(hoy, -1).desde); // el primer día del mes anterior: entra en la comparación
    await pedido(a, [{ productoId: yerba, cantidad: 50 }], 'pendiente');
    await pedido(a, [{ productoId: yerba, cantidad: 40 }], 'cancelado');
  });

  it('ventas por día: solo cuentan los pedidos entregados, con su ticket promedio', async () => {
    const t = await tabla('ventas', `?desde=${limitesDelMes(hoy).desde}&hasta=${hoy}`);
    expect(t.filas).toHaveLength(1);
    expect(t.filas[0]).toMatchObject({ periodo: hoy, pedidos: 3, total: '6600.00', ticket: '2200.00' });
    expect(t.totales).toMatchObject({ pedidos: 3, total: '6600.00' });
  });

  it('por defecto toma lo que va del mes y agrupa por día, semana o mes', async () => {
    expect((await tabla('ventas')).totales).toMatchObject({ total: '6600.00' });
    const mes = await tabla('ventas', `?desde=${limitesDelMes(hoy, -1).desde}&hasta=${hoy}&agrupar=mes`);
    expect(mes.filas.map((f) => f.total)).toEqual(['2000.00', '6600.00']);
    expect(mes.filas.every((f) => /^\d{4}-\d{2}-01$/.test(String(f.periodo)))).toBe(true);
    const semana = await tabla('ventas', `?desde=${limitesDelMes(hoy).desde}&hasta=${hoy}&agrupar=semana`);
    expect(sumaFilas(semana, 'total')).toBe(6600);
  });

  it('valida el período', async () => {
    expect((await get(admin, '/api/reportes/ventas?desde=2026-10-10&hasta=2026-10-01')).status).toBe(400);
    expect((await get(admin, '/api/reportes/ventas?desde=2020-01-01&hasta=2026-10-01')).status).toBe(400);
    expect((await get(admin, '/api/reportes/ventas?desde=ayer')).status).toBe(400);
    expect((await get(admin, '/api/reportes/ventas?agrupar=siglo')).status).toBe(400);
  });

  it('productos más vendidos, con unidades, importe y porcentaje', async () => {
    const t = await tabla('productos');
    expect(t.filas.map((f) => [f.nombre, f.unidades, f.importe])).toEqual([
      ['Yerba reportes', 5, '5000.00'],
      ['=HYPERLINK("http://x.test","clic")', 11, '1100.00'],
      ['Arroz reportes', 1, '500.00'],
    ]);
    expect(sumaFilas(t, 'porcentaje')).toBeCloseTo(100, 0);
    expect((await tabla('productos', '?limite=1')).filas).toHaveLength(1);
  });

  it('ventas por comercio y por zona (los comercios sin zona van aparte)', async () => {
    const comercios = await tabla('comercios');
    expect(comercios.filas).toHaveLength(3);
    expect(comercios.filas[0]).toMatchObject({ total: '3000.00', pedidos: 1 });
    expect(sumaFilas(comercios, 'porcentaje')).toBeCloseTo(100, 0);
    const zonas = await tabla('zonas');
    expect(zonas.filas.map((f) => [f.zona, f.total])).toEqual([['Zona Norte', '3000.00'], ['Zona Sur', '2500.00'], ['Sin zona', '1100.00']]);
    expect(zonas.totales).toMatchObject({ total: '6600.00', pedidos: 3 });
  });

  it('otra distribuidora no ve estos números', async () => {
    const t = await (await request(e.app).get('/api/reportes/ventas').set(conToken((await iniciarSesion(e.app, 'admin@marquez.test')).token))).body;
    expect(t.totales?.total).not.toBe('6600.00');
  });

  it('el resumen: ventas del mes, variación, 12 meses, zonas, productos y pedidos por confirmar', async () => {
    const r = (await get(admin, '/api/reportes/resumen')).body;
    expect(r).toMatchObject({ ventasMes: '6600.00', ventasMesAnterior: '2000.00', variacionPct: 230, diaDelMes: Number(hoy.slice(8, 10)), pedidosMes: 3, ticketPromedio: '2200.00' });
    expect(r.ventasPorMes).toHaveLength(12);
    expect(r.ventasPorMes.find((m: { mes: string }) => m.mes === hoy.slice(0, 7)).total).toBe('6600.00');
    expect(r.porZona[0]).toMatchObject({ zona: 'Zona Norte', total: '3000.00' });
    expect(r.topProductos[0]).toMatchObject({ nombre: 'Yerba reportes', unidades: 5 });
    expect(r.pedidosPorConfirmar.pendiente).toBe(1);
  });

  it('el resumen de una distribuidora sin ventas no falla (variación nula)', async () => {
    await e.pool.query("INSERT INTO distribuidoras (nombre, cuit) VALUES ('Vacía', '30-70717171-3')");
    const id = Number((await e.pool.query("SELECT id FROM distribuidoras WHERE nombre = 'Vacía'")).rows[0].id);
    await insertarUsuario(e.pool, { email: 'admin.vacia@example.com', rol: 'admin', distribuidoraId: id });
    const r = (await get(await iniciarSesion(e.app, 'admin.vacia@example.com'), '/api/reportes/resumen')).body;
    expect(r).toMatchObject({ ventasMes: '0.00', variacionPct: null, pedidosMes: 0, ticketPromedio: '0.00', topProductos: [], porZona: [] });
  });
});

describe('por qué se pierden ventas', () => {
  it('cuenta las incidencias por motivo y los productos que faltaron', async () => {
    const c = await nuevoComercio(null);
    const escaso = await nuevoProducto('Producto escaso', 800, 2);
    const p = await pedido(c, [{ productoId: escaso, cantidad: 5 }], 'pendiente');
    await post(admin, `/api/pedidos/${p}/confirmar`); // sin stock → revisar
    const perdidas = await tabla('perdidas');
    const fila = perdidas.filas.find((f) => f.motivo === 'Sin stock suficiente')!;
    expect(fila.pedidos).toBeGreaterThanOrEqual(1);
    expect(Number(fila.monto)).toBeGreaterThanOrEqual(2400); // 3 unidades × $800
    const faltantes = await tabla('faltantes');
    expect(faltantes.filas.find((f) => f.nombre === 'Producto escaso')).toMatchObject({ unidades: 3, monto: '2400.00', stock: 2, veces: 1 });
    await post(c.sesion, `/api/pedidos/${p}/cancelar`);
    expect((await tabla('perdidas')).filas.find((f) => f.motivo === 'Sin stock suficiente')!.cancelados).toBeGreaterThanOrEqual(1);
  });
});

describe('exportar a CSV', () => {
  it('genera un CSV para Excel (BOM, punto y coma, coma decimal) y lo audita', async () => {
    const res = await get(admin, '/api/reportes/productos?formato=csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="productos-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv"/);
    const texto = res.text;
    expect(texto.startsWith('﻿')).toBe(true);
    const lineas = texto.slice(0, -2).split('\r\n'); // sin el salto de línea final (trim() también borraría el BOM)
    expect(lineas[0]).toBe('﻿Código;Producto;Categoría;Unidades;Pedidos;Importe;% del total');
    expect(lineas[1]).toContain(';Yerba reportes;Sin categoría;5;');
    expect(lineas[1]).toContain(';5000,00;');
    expect(lineas.at(-1)!.startsWith('Total;')).toBe(true);
    const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'reporte.exportar' ORDER BY id DESC LIMIT 1");
    expect(rows[0].datos).toMatchObject({ nombre: 'productos' });
  });

  it('neutraliza las fórmulas: un nombre que empieza con = no se ejecuta al abrir el archivo en Excel', async () => {
    const texto = (await get(admin, '/api/reportes/productos?formato=csv')).text;
    expect(texto).toContain(`"'=HYPERLINK(""http://x.test"",""clic"")"`);
    expect(texto).not.toMatch(/(^|;)=HYPERLINK/m);
  });

  it('escapa comillas, saltos de línea y separadores', () => {
    const csv = tablaACsv({ nombre: 'ventas', titulo: 't', desde: '2026-01-01', hasta: '2026-01-02', columnas: [{ clave: 'a', titulo: 'A;B', tipo: 'texto' }, { clave: 'n', titulo: 'N', tipo: 'moneda' }], filas: [{ a: 'uno; "dos"\ntres', n: '1234.5' }, { a: '+cmd', n: null }, { a: '-1', n: 'x' }], totales: null });
    expect(csv).toBe('﻿"A;B";N\r\n"uno; ""dos""\ntres";1234,50\r\n\'+cmd;\r\n\'-1;x\r\n');
  });
});
