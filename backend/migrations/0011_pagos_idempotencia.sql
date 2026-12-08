-- Up Migration

-- Clave de idempotencia de los pagos: si el registro de un cobro se reintenta (red caída, doble clic),
-- el servidor reconoce la clave y devuelve el mismo pago en lugar de cobrar dos veces.
ALTER TABLE pagos ADD COLUMN clave_idempotencia VARCHAR(64);
CREATE UNIQUE INDEX pagos_clave_idempotencia_unica
  ON pagos (distribuidora_id, comercio_id, clave_idempotencia)
  WHERE clave_idempotencia IS NOT NULL;

-- Down Migration

DROP INDEX pagos_clave_idempotencia_unica;
ALTER TABLE pagos DROP COLUMN clave_idempotencia;
