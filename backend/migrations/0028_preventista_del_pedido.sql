-- Up Migration

-- Preventista que tenía el comercio cuando se hizo el pedido. Las ventas y comisiones se calculan con este dato:
-- si después el comercio pasa a otro preventista, lo ya vendido no cambia de dueño.
ALTER TABLE pedidos ADD COLUMN preventista_id INTEGER;
ALTER TABLE pedidos ADD CONSTRAINT pedidos_preventista_fk FOREIGN KEY (preventista_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id);
CREATE INDEX pedidos_preventista_idx ON pedidos (preventista_id);

-- Los pedidos que ya existían quedan con el preventista que tiene hoy su comercio.
UPDATE pedidos p SET preventista_id = c.preventista_id FROM comercios c WHERE c.id = p.comercio_id AND c.preventista_id IS NOT NULL;

-- Down Migration

DROP INDEX pedidos_preventista_idx;
ALTER TABLE pedidos DROP CONSTRAINT pedidos_preventista_fk;
ALTER TABLE pedidos DROP COLUMN preventista_id;
