-- Up Migration

-- El preventista visita a los comercios y les toma el pedido. Tiene una cartera: los comercios que atiende.
-- Todo pedido de un comercio de su cartera le cuenta a él, lo cargue él o lo haga el propio comercio.
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'administrativo', 'vendedor', 'preventista', 'deposito', 'repartidor', 'comercio', 'dueno'));

-- Preventista que atiende al comercio (NULL = sin asignar). La clave compuesta impide asignar uno de otra distribuidora.
ALTER TABLE comercios ADD COLUMN preventista_id INTEGER;
ALTER TABLE comercios ADD CONSTRAINT comercios_preventista_fk FOREIGN KEY (preventista_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id);
CREATE INDEX comercios_preventista_idx ON comercios (preventista_id);

-- Down Migration

DROP INDEX comercios_preventista_idx;
ALTER TABLE comercios DROP CONSTRAINT comercios_preventista_fk;
ALTER TABLE comercios DROP COLUMN preventista_id;
UPDATE usuarios SET rol = 'vendedor' WHERE rol = 'preventista';
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'administrativo', 'vendedor', 'deposito', 'repartidor', 'comercio', 'dueno'));
