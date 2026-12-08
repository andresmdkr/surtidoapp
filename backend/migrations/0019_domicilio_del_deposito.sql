-- Up Migration

-- Dirección del depósito de reparto, cuando es distinta del domicilio comercial (el de Facturación). Si está vacía se usa el domicilio comercial.
ALTER TABLE distribuidoras ADD COLUMN domicilio_deposito VARCHAR(200);

-- Down Migration

ALTER TABLE distribuidoras DROP COLUMN domicilio_deposito;
