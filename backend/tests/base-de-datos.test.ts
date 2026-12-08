import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrar } from '../src/db/migrar.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { sembrar } from '../src/db/seed/sembrar.js';
import { prepararBaseVacia } from './ayudantes.js';

const TOTAL_MIGRACIONES = readdirSync(path.resolve(import.meta.dirname, '../migrations')).filter((f) => f.endsWith('.sql')).length;

let pool: Pool;
let url: string;

const uno = async (sql: string, params: unknown[] = []): Promise<Record<string, string>> =>
  (await pool.query(sql, params)).rows[0] as Record<string, string>;

describe('migraciones', () => {
  beforeAll(async () => {
    url = await prepararBaseVacia();
    pool = crearPool(url);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('se aplican, se revierten todas y se vuelven a aplicar', async () => {
    const aplicadas = await migrar(url);
    expect(aplicadas).toHaveLength(TOTAL_MIGRACIONES);

    for (let i = 0; i < aplicadas.length; i++) await migrar(url, 'abajo');
    const tablas = await uno(
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'pgmigrations'",
    );
    expect(Number(tablas.count)).toBe(0);

    expect(await migrar(url)).toHaveLength(TOTAL_MIGRACIONES);
  });
});

describe('datos de ejemplo y restricciones', () => {
  beforeAll(async () => {
    url = await prepararBaseVacia();
    await migrar(url);
    pool = crearPool(url);
    await sembrar(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('el seed no se puede ejecutar dos veces sobre la misma base', async () => {
    await expect(sembrar(pool)).rejects.toThrow(/ya tiene datos/);
  });

  it('el stock de cada producto es la suma de sus movimientos', async () => {
    const r = await uno(
      `SELECT count(*) FROM productos p
       WHERE p.stock <> (SELECT COALESCE(SUM(cantidad), 0) FROM movimientos_stock WHERE producto_id = p.id)`,
    );
    expect(Number(r.count)).toBe(0);
  });

  it('el stock_resultante del último movimiento coincide con el stock del producto', async () => {
    const r = await uno(
      `SELECT count(*) FROM productos p
       WHERE p.stock <> (SELECT stock_resultante FROM movimientos_stock
                         WHERE producto_id = p.id ORDER BY creado_en DESC, id DESC LIMIT 1)`,
    );
    expect(Number(r.count)).toBe(0);
  });

  it('los importes de cada pedido son la suma de su detalle y neto + IVA = total', async () => {
    const r = await uno(
      `SELECT count(*) FROM pedidos p
       WHERE p.total <> (SELECT COALESCE(SUM(subtotal), 0) FROM detalle_pedido WHERE pedido_id = p.id)
          OR p.subtotal_neto <> (SELECT COALESCE(SUM(subtotal_neto), 0) FROM detalle_pedido WHERE pedido_id = p.id)
          OR p.total_iva <> (SELECT COALESCE(SUM(subtotal_iva), 0) FROM detalle_pedido WHERE pedido_id = p.id)`,
    );
    expect(Number(r.count)).toBe(0);
  });

  it('cada pedido entregado tiene exactamente un débito en la cuenta corriente', async () => {
    const r = await uno(
      `SELECT count(*) FROM pedidos p
       WHERE (p.estado = 'entregado') <>
             EXISTS (SELECT 1 FROM movimientos_cuenta WHERE pedido_id = p.id AND origen = 'pedido')`,
    );
    expect(Number(r.count)).toBe(0);
  });

  it('el saldo de la vista coincide con débitos − créditos y nunca es negativo', async () => {
    const r = await uno(
      `SELECT count(*) FROM saldos_comercio s
       WHERE s.saldo <> (SELECT COALESCE(SUM(CASE WHEN tipo = 'debito' THEN importe ELSE -importe END), 0)
                         FROM movimientos_cuenta WHERE comercio_id = s.comercio_id)
          OR s.saldo < 0 OR s.vencido > s.saldo`,
    );
    expect(Number(r.count)).toBe(0);
  });

  it('hay deuda vencida y pedidos en cada estado para probar las pantallas', async () => {
    const vencido = await uno('SELECT COUNT(*) FILTER (WHERE vencido > 0) AS n FROM saldos_comercio');
    expect(Number(vencido.n)).toBeGreaterThan(0);
    const estados = await pool.query('SELECT DISTINCT estado FROM pedidos');
    expect(estados.rows.map((e) => e.estado).sort()).toEqual(
      ['cancelado', 'confirmado', 'entregado', 'pendiente', 'preparado', 'revisar'],
    );
  });

  it('los números de pedido son consecutivos y empiezan en 1', async () => {
    const r = await uno('SELECT MIN(numero) AS min, MAX(numero) AS max, COUNT(*) AS n FROM pedidos');
    expect(Number(r.min)).toBe(1);
    expect(Number(r.max)).toBe(Number(r.n));
  });

  it('impide stock negativo', async () => {
    await expect(pool.query('UPDATE productos SET stock = -1 WHERE id = (SELECT MIN(id) FROM productos)'))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('impide reservar más stock del que hay', async () => {
    await expect(
      pool.query('UPDATE productos SET stock_reservado = stock + 1 WHERE id = (SELECT MIN(id) FROM productos)'),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('el libro de cuenta corriente y los movimientos de stock son de solo escritura', async () => {
    await expect(pool.query('UPDATE movimientos_cuenta SET importe = 1 WHERE id = (SELECT MIN(id) FROM movimientos_cuenta)'))
      .rejects.toMatchObject({ code: '23000' });
    await expect(pool.query('DELETE FROM movimientos_stock WHERE id = (SELECT MIN(id) FROM movimientos_stock)'))
      .rejects.toMatchObject({ code: '23000' });
    await expect(pool.query('DELETE FROM pedido_estados_historial')).rejects.toMatchObject({ code: '23000' });
  });

  it('un movimiento de stock respeta el signo según su tipo', async () => {
    const { rows } = await pool.query('SELECT producto_id, distribuidora_id, stock_resultante FROM movimientos_stock LIMIT 1');
    const m = rows[0];
    await expect(
      pool.query(
        `INSERT INTO movimientos_stock (distribuidora_id, producto_id, tipo, cantidad, stock_resultante)
         VALUES ($1, $2, 'egreso_pedido', 5, 5)`,
        [m.distribuidora_id, m.producto_id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('impide mezclar datos de dos distribuidoras', async () => {
    const otra = await uno(
      "INSERT INTO distribuidoras (nombre) VALUES ('Otra distribuidora') RETURNING id",
    );
    const comercio = await uno('SELECT id FROM comercios LIMIT 1');
    // El comercio es de la primera distribuidora: un pedido de "Otra" no puede apuntarlo.
    await expect(
      pool.query('INSERT INTO pedidos (distribuidora_id, comercio_id) VALUES ($1, $2)', [otra.id, comercio.id]),
    ).rejects.toMatchObject({ code: '23503' });
    // Tampoco un detalle puede usar un producto de otra distribuidora.
    const pedido = await uno('SELECT id, distribuidora_id FROM pedidos LIMIT 1');
    const producto = await uno('SELECT id FROM productos LIMIT 1');
    await expect(
      pool.query(
        `INSERT INTO detalle_pedido (distribuidora_id, pedido_id, producto_id, cantidad, precio_unitario,
                                     alicuota_iva, precio_unitario_neto, subtotal_neto, subtotal_iva, subtotal)
         VALUES ($1, $2, $3, 1, 121, 21, 100, 100, 21, 121)`,
        [otra.id, pedido.id, producto.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('un usuario "comercio" exige un comercio y los demás roles no pueden tenerlo', async () => {
    const d = await uno('SELECT id FROM distribuidoras ORDER BY id LIMIT 1');
    const c = await uno('SELECT id FROM comercios LIMIT 1');
    await expect(
      pool.query(
        "INSERT INTO usuarios (distribuidora_id, nombre, email, password_hash, rol) VALUES ($1, 'X', 'x1@test.com', 'h', 'comercio')",
        [d.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query(
        "INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol) VALUES ($1, $2, 'X', 'x2@test.com', 'h', 'admin')",
        [d.id, c.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('el email de usuario es único sin distinguir mayúsculas', async () => {
    const d = await uno('SELECT id FROM distribuidoras ORDER BY id LIMIT 1');
    await expect(
      pool.query(
        "INSERT INTO usuarios (distribuidora_id, nombre, email, password_hash, rol) VALUES ($1, 'Dup', 'ADMIN@marquez.test', 'h', 'admin')",
        [d.id],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('una factura emitida debe tener número, CAE y fechas', async () => {
    const p = await uno('SELECT id, distribuidora_id FROM pedidos LIMIT 1');
    await expect(
      pool.query(
        `INSERT INTO facturas (distribuidora_id, pedido_id, tipo, punto_venta, importe_neto, importe_iva, importe_total, estado)
         VALUES ($1, $2, 'A', 1, 100, 21, 121, 'emitida')`,
        [p.distribuidora_id, p.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('la numeración de facturas no se puede repetir', async () => {
    const p = await pool.query('SELECT id, distribuidora_id FROM pedidos ORDER BY id LIMIT 2');
    const [a, b] = p.rows;
    const insertar = (pedidoId: number): Promise<unknown> =>
      pool.query(
        `INSERT INTO facturas (distribuidora_id, pedido_id, tipo, punto_venta, numero, fecha_emision, cae, cae_vencimiento,
                               importe_neto, importe_iva, importe_total, estado)
         VALUES ($1, $2, 'A', 1, 1, CURRENT_DATE, '70000000000001', CURRENT_DATE + 10, 100, 21, 121, 'emitida')`,
        [a.distribuidora_id, pedidoId],
      );
    await insertar(a.id);
    await expect(insertar(b.id)).rejects.toMatchObject({ code: '23505' });
  });

  it('un pago anulado conserva su rastro y no cuenta como imputado', async () => {
    const r = await uno(
      `SELECT count(*) FROM pagos p
       WHERE p.anulado AND NOT EXISTS (SELECT 1 FROM movimientos_cuenta WHERE pago_id = p.id AND origen = 'anulacion_pago')`,
    );
    expect(Number(r.count)).toBe(0);
  });
});
