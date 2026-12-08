-- Up Migration

-- Clave de idempotencia: la app del comercio genera una clave por cada envío de pedido. Si la red falla y
-- el envío se reintenta (o se toca dos veces el botón), el servidor reconoce la clave y devuelve el mismo
-- pedido en lugar de crear uno duplicado.
ALTER TABLE pedidos ADD COLUMN clave_idempotencia VARCHAR(64);
CREATE UNIQUE INDEX pedidos_clave_idempotencia_unica
  ON pedidos (distribuidora_id, comercio_id, clave_idempotencia)
  WHERE clave_idempotencia IS NOT NULL;

-- Down Migration

DROP INDEX pedidos_clave_idempotencia_unica;
ALTER TABLE pedidos DROP COLUMN clave_idempotencia;
