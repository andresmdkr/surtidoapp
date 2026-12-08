/** Hoy en Argentina, como fecha, para usar dentro de una consulta. */
export const HOY_ARGENTINA_SQL = "(NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date";

/** Condición (sobre un alias `prom` de `promociones`) para que la oferta rija hoy sobre el producto `alias`. */
const rigeHoy = (alias: string): string => `prom.producto_id = ${alias}.id AND prom.activa AND ${HOY_ARGENTINA_SQL} BETWEEN prom.desde AND prom.hasta AND prom.precio_promocional < ${alias}.precio`;

/**
 * SQL del precio que rige hoy para el producto `alias` (IVA incluido): el de la oferta vigente, si baja el precio, o el
 * normal. Es el precio con el que se arman los pedidos.
 */
export const precioVigenteSql = (alias = 'p'): string => `COALESCE((SELECT MIN(prom.precio_promocional) FROM promociones prom WHERE ${rigeHoy(alias)}), ${alias}.precio)`;

/** `LEFT JOIN LATERAL` con la oferta vigente del producto `alias` (columnas `o.promo_id`, `o.lote`, `o.precio_promocional` y `o.hasta`). */
export const ofertaVigenteSql = (alias = 'p'): string =>
  `LEFT JOIN LATERAL (SELECT prom.id AS promo_id, prom.lote::text AS lote, prom.precio_promocional, prom.hasta::text AS hasta FROM promociones prom WHERE ${rigeHoy(alias)} ORDER BY prom.precio_promocional LIMIT 1) o ON TRUE`;

/**
 * SQL del precio con el que un pedido hecho con la oferta sigue valiendo aunque la oferta haya terminado: si el precio de la
 * línea `d` era el de una oferta vigente el día que se hizo el pedido `ped`, ese precio sigue siendo el «actual» de la línea.
 */
export const precioHonradoSql = (linea = 'd', pedido = 'ped', producto = 'p'): string =>
  `CASE WHEN EXISTS (SELECT 1 FROM promociones prom WHERE prom.producto_id = ${producto}.id AND prom.precio_promocional = ${linea}.precio_unitario
                      AND (${pedido}.creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date BETWEEN prom.desde AND prom.hasta)
        THEN ${linea}.precio_unitario ELSE ${precioVigenteSql(producto)} END`;
