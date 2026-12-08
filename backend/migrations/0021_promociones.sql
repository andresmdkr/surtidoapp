-- Up Migration

-- Ofertas: un precio promocional (IVA incluido, como el precio normal) para un producto durante unas fechas. Mientras
-- rige, el comercio ve el precio normal tachado y el de oferta, y los pedidos se arman con el de oferta. Los pedidos ya
-- hechos conservan el precio con el que se hicieron.
CREATE TABLE promociones (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id   INTEGER NOT NULL REFERENCES distribuidoras(id),
  producto_id        INTEGER NOT NULL,
  precio_promocional NUMERIC(12,2) NOT NULL CHECK (precio_promocional >= 0),
  desde              DATE NOT NULL,
  hasta              DATE NOT NULL,
  -- Se puede pausar sin borrarla.
  activa             BOOLEAN NOT NULL DEFAULT TRUE,
  creado_por         INTEGER REFERENCES usuarios(id),
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (hasta >= desde),
  FOREIGN KEY (producto_id, distribuidora_id) REFERENCES productos (id, distribuidora_id)
);

CREATE INDEX promociones_producto_idx ON promociones (distribuidora_id, producto_id);

-- Down Migration

DROP TABLE promociones;
