-- Up Migration

-- Una promoción puede abarcar varios productos con el mismo descuento (una línea de marca, una categoría, una selección):
-- cada producto tiene su fila, y las que se cargaron juntas comparten el mismo «lote» y un título opcional para
-- administrarlas a la vez (pausar, cambiar fechas o descuento, borrar).
ALTER TABLE promociones
  ADD COLUMN lote   UUID,
  ADD COLUMN titulo VARCHAR(80);

CREATE INDEX promociones_lote_idx ON promociones (lote) WHERE lote IS NOT NULL;

-- Down Migration

DROP INDEX promociones_lote_idx;
ALTER TABLE promociones DROP COLUMN titulo, DROP COLUMN lote;
