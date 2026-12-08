-- Up Migration

-- Porcentaje de comisión del preventista sobre lo que se le entrega a su cartera (NULL = sin comisión cargada).
ALTER TABLE usuarios ADD COLUMN comision_porcentaje NUMERIC(5, 2) CHECK (comision_porcentaje >= 0 AND comision_porcentaje <= 100);

-- Down Migration

ALTER TABLE usuarios DROP COLUMN comision_porcentaje;
