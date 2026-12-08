import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import type { Cliente } from '../../db/pool.js';
import { noEncontrado } from '../../errores.js';

/**
 * Bloquea la fila del comercio. Todo lo que cambia su cuenta (registrar o anular un pago, entregar un pedido)
 * pasa por acá primero: así las operaciones sobre la misma cuenta se hacen de a una y la imputación de
 * pagos a deudas nunca se pisa.
 */
export async function bloquearComercio(c: Cliente, distribuidoraId: number, comercioId: number): Promise<void> {
  const { rows } = await c.query('SELECT 1 FROM comercios WHERE id = $1 AND distribuidora_id = $2 FOR UPDATE', [comercioId, distribuidoraId]);
  if (rows.length === 0) throw noEncontrado('El comercio');
}

/**
 * Imputa los pagos con saldo libre a las deudas pendientes del comercio, de la más antigua (por vencimiento)
 * a la más nueva. Se vuelve a llamar cada vez que aparece una deuda nueva, un pago nuevo o se anula un pago,
 * así lo "pendiente" y lo "vencido" siempre reflejan la realidad. El comercio debe estar bloqueado.
 * Devuelve lo imputado, en centavos.
 */
export async function reimputarPagos(c: Cliente, comercioId: number): Promise<number> {
  const { rows: pagos } = await c.query<{ id: number; libre: string }>(
    `SELECT p.id, p.monto - COALESCE(SUM(a.importe), 0) AS libre
     FROM pagos p LEFT JOIN pago_aplicaciones a ON a.pago_id = p.id
     WHERE p.comercio_id = $1 AND NOT p.anulado
     GROUP BY p.id HAVING p.monto - COALESCE(SUM(a.importe), 0) > 0
     ORDER BY p.creado_en, p.id`,
    [comercioId],
  );
  if (pagos.length === 0) return 0;
  const { rows: deudas } = await c.query<{ movimiento_id: number; pendiente: string }>(
    `SELECT movimiento_id, pendiente FROM deudas_pendientes
     WHERE comercio_id = $1 AND pendiente > 0 ORDER BY fecha_vencimiento NULLS LAST, movimiento_id`,
    [comercioId],
  );

  let aplicado = 0;
  let d = 0;
  const pendienteDe = deudas.map((x) => pesosACentavos(x.pendiente));
  for (const pago of pagos) {
    let libre = pesosACentavos(pago.libre);
    while (libre > 0 && d < deudas.length) {
      const monto = Math.min(libre, pendienteDe[d]!);
      await c.query(
        `INSERT INTO pago_aplicaciones (pago_id, movimiento_id, importe) VALUES ($1, $2, $3)
         ON CONFLICT (pago_id, movimiento_id) DO UPDATE SET importe = pago_aplicaciones.importe + EXCLUDED.importe`,
        [pago.id, deudas[d]!.movimiento_id, centavosAPesos(monto)],
      );
      libre -= monto;
      pendienteDe[d] = pendienteDe[d]! - monto;
      aplicado += monto;
      if (pendienteDe[d] === 0) d++;
    }
    if (d >= deudas.length) break;
  }
  return aplicado;
}
