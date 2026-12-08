-- Up Migration

-- Cuando un pedido sale del recorrido sin haberse entregado (se terminó el recorrido o se lo dejó para más adelante) se
-- guarda cuándo y por qué, para que el comercio lo vea en su pedido y no solo en la notificación.
ALTER TABLE pedidos
  ADD COLUMN reparto_detenido_en     TIMESTAMPTZ,
  ADD COLUMN reparto_detenido_motivo VARCHAR(200);

-- Down Migration

ALTER TABLE pedidos DROP COLUMN reparto_detenido_motivo, DROP COLUMN reparto_detenido_en;
