-- Up Migration

CREATE TABLE pedidos (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  -- Número legible y consecutivo por distribuidora (se asigna solo al insertar).
  numero           INTEGER NOT NULL,
  comercio_id      INTEGER NOT NULL,
  usuario_id       INTEGER,  -- quién lo hizo
  estado           VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                     CHECK (estado IN
                       ('pendiente', 'revisar', 'confirmado', 'preparado', 'entregado', 'cancelado')),
  fecha_entrega    DATE,
  subtotal_neto    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal_neto >= 0),
  total_iva        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_iva >= 0),
  total            NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),  -- IVA incluido
  observaciones    TEXT,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  UNIQUE (distribuidora_id, numero),
  CHECK (total = subtotal_neto + total_iva),
  FOREIGN KEY (comercio_id, distribuidora_id) REFERENCES comercios (id, distribuidora_id),
  FOREIGN KEY (usuario_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id)
);
CREATE INDEX pedidos_estado_idx ON pedidos (distribuidora_id, estado, creado_en DESC);
CREATE INDEX pedidos_comercio_idx ON pedidos (comercio_id, creado_en DESC);
CREATE INDEX pedidos_entrega_idx ON pedidos (distribuidora_id, fecha_entrega);

CREATE FUNCTION pedidos_asignar_numero() RETURNS trigger AS $$
BEGIN
  IF NEW.numero IS NULL THEN
    NEW.numero = siguiente_numero(NEW.distribuidora_id, 'pedido');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- El trigger BEFORE corre antes de validar el NOT NULL, así que se puede insertar sin número.
CREATE TRIGGER pedidos_numero BEFORE INSERT ON pedidos
  FOR EACH ROW EXECUTE FUNCTION pedidos_asignar_numero();

CREATE TRIGGER pedidos_actualizado BEFORE UPDATE ON pedidos
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();

CREATE TABLE detalle_pedido (
  id                     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id       INTEGER NOT NULL REFERENCES distribuidoras(id),
  pedido_id              INTEGER NOT NULL,
  producto_id            INTEGER NOT NULL,
  cantidad               INTEGER NOT NULL CHECK (cantidad > 0),
  -- Valores del momento en que se hizo el pedido: el historial no cambia si el producto cambia.
  precio_unitario        NUMERIC(12,2) NOT NULL CHECK (precio_unitario >= 0),   -- IVA incluido
  alicuota_iva           NUMERIC(4,2) NOT NULL,
  precio_unitario_neto   NUMERIC(14,4) NOT NULL CHECK (precio_unitario_neto >= 0),
  subtotal_neto          NUMERIC(12,2) NOT NULL CHECK (subtotal_neto >= 0),
  subtotal_iva           NUMERIC(12,2) NOT NULL CHECK (subtotal_iva >= 0),
  subtotal               NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  UNIQUE (pedido_id, producto_id),
  CHECK (subtotal = subtotal_neto + subtotal_iva),
  FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id),
  FOREIGN KEY (producto_id, distribuidora_id) REFERENCES productos (id, distribuidora_id)
);
CREATE INDEX detalle_pedido_producto_idx ON detalle_pedido (producto_id);

-- Un pedido puede quedar en "revisar" por varios motivos y por línea. Alimenta el reporte
-- "por qué se pierden ventas".
CREATE TABLE pedido_incidencias (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id  INTEGER NOT NULL REFERENCES distribuidoras(id),
  pedido_id         INTEGER NOT NULL,
  detalle_pedido_id INTEGER REFERENCES detalle_pedido(id),
  motivo            VARCHAR(30) NOT NULL
                      CHECK (motivo IN
                        ('sin_stock', 'limite_credito', 'precio_desactualizado', 'deuda_vencida', 'otro')),
  detalle           TEXT,
  cantidad_faltante INTEGER CHECK (cantidad_faltante IS NULL OR cantidad_faltante > 0),
  monto_afectado    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (monto_afectado >= 0),
  resuelta          BOOLEAN NOT NULL DEFAULT FALSE,
  resuelta_por      INTEGER,
  resuelta_en       TIMESTAMPTZ,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id),
  FOREIGN KEY (resuelta_por, distribuidora_id) REFERENCES usuarios (id, distribuidora_id)
);
CREATE INDEX pedido_incidencias_pedido_idx ON pedido_incidencias (pedido_id);
CREATE INDEX pedido_incidencias_motivo_idx ON pedido_incidencias (distribuidora_id, motivo, creado_en);

-- Historial de cambios de estado (quién y cuándo). Solo se agrega.
CREATE TABLE pedido_estados_historial (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  pedido_id        INTEGER NOT NULL,
  estado_anterior  VARCHAR(20),
  estado_nuevo     VARCHAR(20) NOT NULL
                     CHECK (estado_nuevo IN
                       ('pendiente', 'revisar', 'confirmado', 'preparado', 'entregado', 'cancelado')),
  usuario_id       INTEGER,
  comentario       TEXT,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id),
  FOREIGN KEY (usuario_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id)
);
CREATE INDEX pedido_estados_historial_pedido_idx ON pedido_estados_historial (pedido_id, creado_en);
CREATE TRIGGER pedido_estados_historial_inmutable BEFORE UPDATE OR DELETE ON pedido_estados_historial
  FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();

-- Ahora que existe pedidos, se completa la clave foránea de los movimientos de stock.
ALTER TABLE movimientos_stock
  ADD FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id);

-- Down Migration

ALTER TABLE movimientos_stock DROP CONSTRAINT movimientos_stock_pedido_id_distribuidora_id_fkey;
DROP TABLE pedido_estados_historial;
DROP TABLE pedido_incidencias;
DROP TABLE detalle_pedido;
DROP TABLE pedidos;
DROP FUNCTION pedidos_asignar_numero();
