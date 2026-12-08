-- Up Migration

-- Excepciones que alguien autorizó para un pedido (límite de crédito, deuda vencida). Quedan guardadas en el pedido para
-- que valgan aunque otra persona (por ejemplo, ventas resolviendo el stock) sea quien lo confirme después.
ALTER TABLE pedidos ADD COLUMN excepciones_autorizadas TEXT[] NOT NULL DEFAULT '{}';

-- Down Migration

ALTER TABLE pedidos DROP COLUMN excepciones_autorizadas;
