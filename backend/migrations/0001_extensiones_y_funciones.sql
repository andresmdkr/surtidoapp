-- Up Migration

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Mantiene actualizado_en en cada UPDATE.
CREATE FUNCTION set_actualizado_en() RETURNS trigger AS $$
BEGIN
  NEW.actualizado_en = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Impide modificar o borrar filas de tablas que son registros históricos (solo se agregan).
CREATE FUNCTION bloquear_modificacion() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % es de solo escritura: no se permite % (corregí con un nuevo registro)',
    TG_TABLE_NAME, TG_OP USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

-- Contadores secuenciales por distribuidora (por ejemplo, número de pedido), seguros ante concurrencia.
CREATE TABLE contadores (
  distribuidora_id INTEGER NOT NULL,
  nombre           VARCHAR(40) NOT NULL,
  valor            INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (distribuidora_id, nombre)
);

CREATE FUNCTION siguiente_numero(p_distribuidora_id INTEGER, p_nombre VARCHAR) RETURNS INTEGER AS $$
DECLARE
  v_valor INTEGER;
BEGIN
  INSERT INTO contadores (distribuidora_id, nombre, valor)
  VALUES (p_distribuidora_id, p_nombre, 1)
  ON CONFLICT (distribuidora_id, nombre) DO UPDATE SET valor = contadores.valor + 1
  RETURNING valor INTO v_valor;
  RETURN v_valor;
END;
$$ LANGUAGE plpgsql;

-- Down Migration

DROP FUNCTION siguiente_numero(INTEGER, VARCHAR);
DROP TABLE contadores;
DROP FUNCTION bloquear_modificacion();
DROP FUNCTION set_actualizado_en();
DROP EXTENSION IF EXISTS pg_trgm;
DROP EXTENSION IF EXISTS citext;
