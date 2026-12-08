-- Up Migration

-- Quién lleva cada pedido en camino (para avisar a la próxima parada de SU recorrido y no de otro repartidor) y si el
-- recorrido está en pausa (mientras dura, no se avisa a la próxima parada).
ALTER TABLE pedidos
  ADD COLUMN repartidor_id        INTEGER REFERENCES usuarios(id),
  ADD COLUMN reparto_pausado_en   TIMESTAMPTZ;

-- Down Migration

ALTER TABLE pedidos DROP COLUMN reparto_pausado_en, DROP COLUMN repartidor_id;
