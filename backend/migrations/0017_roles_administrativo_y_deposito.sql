-- Up Migration

-- Dos roles nuevos para una distribuidora típica: «administrativo» (cobranzas y facturación) y «deposito» (prepara pedidos y controla el stock).
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'administrativo', 'vendedor', 'deposito', 'repartidor', 'comercio', 'dueno'));

-- Down Migration

UPDATE usuarios SET rol = 'vendedor' WHERE rol IN ('administrativo', 'deposito');
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'vendedor', 'repartidor', 'comercio', 'dueno'));
