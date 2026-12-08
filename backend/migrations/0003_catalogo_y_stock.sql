-- Up Migration

CREATE TABLE categorias (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  nombre           VARCHAR(60) NOT NULL,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  UNIQUE (distribuidora_id, nombre)
);

CREATE TABLE productos (
  id                    INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id      INTEGER NOT NULL REFERENCES distribuidoras(id),
  categoria_id          INTEGER,
  codigo                VARCHAR(40),
  nombre                VARCHAR(100) NOT NULL,
  descripcion           TEXT,
  imagen_url            TEXT,
  -- Presentación de venta: el precio y el stock se expresan en esta unidad (ej. "caja x 24").
  unidad_venta          VARCHAR(20) NOT NULL DEFAULT 'unidad'
                          CHECK (unidad_venta IN ('unidad', 'caja', 'bulto', 'pack', 'display')),
  unidades_por_bulto    INTEGER NOT NULL DEFAULT 1 CHECK (unidades_por_bulto > 0),
  -- Precio por unidad de venta, IVA INCLUIDO. El neto y el IVA se derivan con alicuota_iva.
  precio                NUMERIC(12,2) NOT NULL CHECK (precio >= 0),
  alicuota_iva          NUMERIC(4,2) NOT NULL DEFAULT 21.00
                          CHECK (alicuota_iva IN (0, 2.50, 5.00, 10.50, 21.00, 27.00)),
  stock                 INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  -- Stock comprometido por pedidos confirmados (su uso exacto se define en la etapa 4).
  stock_reservado       INTEGER NOT NULL DEFAULT 0,
  stock_minimo          INTEGER NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  activo                BOOLEAN NOT NULL DEFAULT TRUE,
  precio_actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_en             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  UNIQUE (distribuidora_id, codigo),
  CHECK (stock_reservado >= 0 AND stock_reservado <= stock),
  FOREIGN KEY (categoria_id, distribuidora_id) REFERENCES categorias (id, distribuidora_id)
);
CREATE INDEX productos_catalogo_idx ON productos (distribuidora_id, activo, categoria_id);
CREATE INDEX productos_nombre_trgm_idx ON productos USING gin (nombre gin_trgm_ops);

-- Registra la fecha del último cambio de precio (sirve para detectar "precio desactualizado").
CREATE FUNCTION productos_marcar_cambio_precio() RETURNS trigger AS $$
BEGIN
  IF NEW.precio IS DISTINCT FROM OLD.precio THEN
    NEW.precio_actualizado_en = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER productos_precio BEFORE UPDATE ON productos
  FOR EACH ROW EXECUTE FUNCTION productos_marcar_cambio_precio();
CREATE TRIGGER productos_actualizado BEFORE UPDATE ON productos
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();

-- Cada cambio de stock deja un movimiento. La tabla es de solo escritura.
CREATE TABLE movimientos_stock (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  producto_id      INTEGER NOT NULL,
  tipo             VARCHAR(20) NOT NULL
                     CHECK (tipo IN ('ingreso', 'egreso_pedido', 'ajuste', 'devolucion')),
  cantidad         INTEGER NOT NULL CHECK (cantidad <> 0),  -- positivo suma, negativo resta
  stock_resultante INTEGER NOT NULL CHECK (stock_resultante >= 0),
  pedido_id        INTEGER,  -- la clave foránea se agrega en la migración de pedidos
  usuario_id       INTEGER,
  motivo           TEXT,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (producto_id, distribuidora_id) REFERENCES productos (id, distribuidora_id),
  FOREIGN KEY (usuario_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id),
  -- Los egresos restan y los ingresos/devoluciones suman; los ajustes pueden ir en cualquier sentido.
  CHECK (
    (tipo = 'egreso_pedido' AND cantidad < 0) OR
    (tipo IN ('ingreso', 'devolucion') AND cantidad > 0) OR
    tipo = 'ajuste'
  )
);
CREATE INDEX movimientos_stock_producto_idx ON movimientos_stock (producto_id, creado_en DESC);
CREATE INDEX movimientos_stock_pedido_idx ON movimientos_stock (pedido_id);

CREATE TRIGGER movimientos_stock_inmutable BEFORE UPDATE OR DELETE ON movimientos_stock
  FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();

-- Down Migration

DROP TABLE movimientos_stock;
DROP FUNCTION productos_marcar_cambio_precio() CASCADE;
DROP TABLE productos;
DROP TABLE categorias;
