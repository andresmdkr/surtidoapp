import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { calcularTotales, type EstadoPedido } from '../../dominio/pedidos.js';
import type { Cliente, Pool } from '../../db/pool.js';
import { precioHonradoSql } from '../promociones/precio-vigente.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';

/** Línea de un pedido junto con los datos actuales de su producto, con el producto bloqueado para modificarlo. */
export interface LineaBloqueada {
  lineaId: number;
  productoId: number;
  nombre: string;
  cantidad: number;
  /** Precio con IVA que quedó guardado en el pedido. */
  precioPedido: string;
  alicuotaIva: number;
  /** Precio vigente en el catálogo. */
  precioActual: string;
  stock: number;
  stockReservado: number;
}

/**
 * Trae las líneas de un pedido y BLOQUEA las filas de sus productos (`FOR UPDATE`), siempre en orden de id.
 * El orden fijo evita bloqueos cruzados cuando dos pedidos con los mismos productos se procesan a la vez.
 */
export async function bloquearProductos(c: Cliente, pedidoId: number): Promise<LineaBloqueada[]> {
  const { rows } = await c.query(
    `SELECT d.id AS linea_id, d.cantidad, d.precio_unitario, d.alicuota_iva, p.id AS producto_id, p.nombre,
            ${precioHonradoSql('d', 'ped', 'p')} AS precio, p.stock, p.stock_reservado
     FROM detalle_pedido d JOIN productos p ON p.id = d.producto_id JOIN pedidos ped ON ped.id = d.pedido_id
     WHERE d.pedido_id = $1 ORDER BY p.id FOR UPDATE OF p`,
    [pedidoId],
  );
  return rows.map((r) => ({
    lineaId: r.linea_id,
    productoId: r.producto_id,
    nombre: r.nombre,
    cantidad: r.cantidad,
    precioPedido: r.precio_unitario,
    alicuotaIva: Number(r.alicuota_iva),
    precioActual: r.precio,
    stock: r.stock,
    stockReservado: r.stock_reservado,
  }));
}

/** Suma (o resta, con signo negativo) unidades reservadas de cada producto. Las filas ya deben estar bloqueadas. */
export async function ajustarReserva(c: Cliente, lineas: readonly LineaBloqueada[], signo: 1 | -1): Promise<void> {
  if (lineas.length === 0) return;
  await c.query(
    `UPDATE productos p SET stock_reservado = p.stock_reservado + v.cantidad
     FROM unnest($1::int[], $2::int[]) AS v(id, cantidad) WHERE p.id = v.id`,
    [lineas.map((l) => l.productoId), lineas.map((l) => signo * l.cantidad)],
  );
}

/** Libera la reserva de stock de un pedido confirmado o preparado (al cancelarlo). */
export async function liberarReserva(c: Cliente, pedidoId: number): Promise<void> {
  const lineas = await bloquearProductos(c, pedidoId);
  await ajustarReserva(c, lineas, -1);
}

/** Cambia el estado del pedido y deja el rastro en el historial. */
export async function cambiarEstado(
  c: Cliente,
  actor: UsuarioAutenticado,
  pedidoId: number,
  desde: EstadoPedido,
  hacia: EstadoPedido,
  comentario: string | null,
): Promise<void> {
  await c.query('UPDATE pedidos SET estado = $2 WHERE id = $1', [pedidoId, hacia]);
  await c.query(
    `INSERT INTO pedido_estados_historial (distribuidora_id, pedido_id, estado_anterior, estado_nuevo, usuario_id, comentario)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actor.distribuidoraId, pedidoId, desde, hacia, actor.id, comentario],
  );
}

/**
 * Vuelve a calcular neto, IVA y total de todas las líneas del pedido a partir de su precio y cantidad
 * guardados, y actualiza el pedido. Se usa cuando cambian cantidades o precios.
 */
export async function recalcularTotales(c: Cliente, pedidoId: number): Promise<void> {
  const { rows } = await c.query('SELECT id, cantidad, precio_unitario, alicuota_iva FROM detalle_pedido WHERE pedido_id = $1 ORDER BY id', [pedidoId]);
  const totales = calcularTotales(rows.map((r) => ({ precioCent: pesosACentavos(r.precio_unitario), cantidad: r.cantidad, alicuotaIva: Number(r.alicuota_iva) })));
  if (rows.length > 0) {
    await c.query(
      `UPDATE detalle_pedido d SET precio_unitario_neto = v.neto_unitario, subtotal_neto = v.sub_neto, subtotal_iva = v.sub_iva, subtotal = v.subtotal
       FROM unnest($1::int[], $2::numeric[], $3::numeric[], $4::numeric[], $5::numeric[]) AS v(id, neto_unitario, sub_neto, sub_iva, subtotal)
       WHERE d.id = v.id`,
      [
        rows.map((r) => r.id),
        totales.lineas.map((l) => l.precioUnitarioNeto),
        totales.lineas.map((l) => centavosAPesos(l.subtotalNeto)),
        totales.lineas.map((l) => centavosAPesos(l.subtotalIva)),
        totales.lineas.map((l) => centavosAPesos(l.subtotal)),
      ],
    );
  }
  await c.query('UPDATE pedidos SET subtotal_neto = $2, total_iva = $3, total = $4 WHERE id = $1', [
    pedidoId,
    centavosAPesos(totales.neto),
    centavosAPesos(totales.iva),
    centavosAPesos(totales.total),
  ]);
}

export interface SituacionDeCredito {
  saldo: number;
  vencido: number;
  /** null = sin tope. */
  limite: number | null;
  /** Total de pedidos confirmados o preparados que todavía no se entregaron (ya comprometidos). */
  comprometido: number;
}

/** Situación de crédito de un comercio, en centavos. `excluirPedidoId` deja afuera al pedido que se está evaluando. */
export async function consultarCredito(db: Pool | Cliente, comercioId: number, excluirPedidoId: number | null): Promise<SituacionDeCredito> {
  const { rows } = await db.query(
    `SELECT c.limite_credito, COALESCE(s.saldo, 0) AS saldo, COALESCE(s.vencido, 0) AS vencido,
            COALESCE((SELECT SUM(p.total) FROM pedidos p
                      WHERE p.comercio_id = c.id AND p.estado IN ('confirmado', 'preparado') AND p.id <> $2), 0) AS comprometido
     FROM comercios c LEFT JOIN saldos_comercio s ON s.comercio_id = c.id WHERE c.id = $1`,
    [comercioId, excluirPedidoId ?? 0],
  );
  const f = rows[0];
  return {
    saldo: pesosACentavos(f.saldo),
    vencido: pesosACentavos(f.vencido),
    limite: f.limite_credito === null ? null : pesosACentavos(f.limite_credito),
    comprometido: pesosACentavos(f.comprometido),
  };
}

export const formatearPesos = (centavos: number): string => `$${Math.round(centavos / 100).toLocaleString('es-AR')}`;
