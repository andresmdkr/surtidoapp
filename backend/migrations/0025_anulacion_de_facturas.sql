-- Up Migration

-- Anular una factura electrónica = emitir una nota de crédito que la compensa (ARCA no permite borrar un comprobante
-- autorizado). La factura queda «anulada» y el pedido vuelve a poder facturarse.
ALTER TABLE facturas DROP CONSTRAINT facturas_estado_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_estado_check CHECK (estado IN ('pendiente', 'emitida', 'error', 'anulada'));

ALTER TABLE facturas DROP CONSTRAINT facturas_check1;
ALTER TABLE facturas ADD CONSTRAINT facturas_check1
  CHECK (estado NOT IN ('emitida', 'anulada') OR (numero IS NOT NULL AND cae IS NOT NULL AND cae_vencimiento IS NOT NULL AND fecha_emision IS NOT NULL));

ALTER TABLE facturas ADD COLUMN anulada_en TIMESTAMPTZ;
ALTER TABLE facturas ADD COLUMN motivo_anulacion TEXT;

-- Un pedido tiene como máximo una factura vigente: las que dieron error se reintentan y las anuladas no cuentan.
DROP INDEX facturas_una_por_pedido;
CREATE UNIQUE INDEX facturas_una_por_pedido
  ON facturas (pedido_id) WHERE NOT es_nota_credito AND estado NOT IN ('error', 'anulada');

-- Una factura se anula con una sola nota de crédito (si la primera dio error, se reintenta sobre la misma fila).
CREATE UNIQUE INDEX facturas_una_nota_por_factura
  ON facturas (factura_asociada_id) WHERE es_nota_credito;

-- Down Migration

DROP INDEX facturas_una_nota_por_factura;
DROP INDEX facturas_una_por_pedido;
CREATE UNIQUE INDEX facturas_una_por_pedido ON facturas (pedido_id) WHERE NOT es_nota_credito AND estado <> 'error';
ALTER TABLE facturas DROP COLUMN motivo_anulacion;
ALTER TABLE facturas DROP COLUMN anulada_en;
ALTER TABLE facturas DROP CONSTRAINT facturas_check1;
ALTER TABLE facturas ADD CONSTRAINT facturas_check1
  CHECK (estado <> 'emitida' OR (numero IS NOT NULL AND cae IS NOT NULL AND cae_vencimiento IS NOT NULL AND fecha_emision IS NOT NULL));
ALTER TABLE facturas DROP CONSTRAINT facturas_estado_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_estado_check CHECK (estado IN ('pendiente', 'emitida', 'error'));
