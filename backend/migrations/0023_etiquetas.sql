-- Up Migration

-- Etiquetas: una forma libre de agrupar productos, además de la categoría (una marca, «sin TACC», «verano»…). Un producto
-- puede tener varias. Sirven, por ejemplo, para poner en oferta de una vez todos los productos de una etiqueta.
CREATE TABLE etiquetas (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  nombre           VARCHAR(40) NOT NULL,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id)
);

-- No puede haber dos etiquetas con el mismo nombre (sin distinguir mayúsculas) en una distribuidora.
CREATE UNIQUE INDEX etiquetas_nombre_idx ON etiquetas (distribuidora_id, LOWER(nombre));

CREATE TABLE producto_etiquetas (
  distribuidora_id INTEGER NOT NULL,
  producto_id      INTEGER NOT NULL,
  etiqueta_id      INTEGER NOT NULL,
  PRIMARY KEY (producto_id, etiqueta_id),
  FOREIGN KEY (producto_id, distribuidora_id) REFERENCES productos (id, distribuidora_id) ON DELETE CASCADE,
  FOREIGN KEY (etiqueta_id, distribuidora_id) REFERENCES etiquetas (id, distribuidora_id) ON DELETE CASCADE
);

CREATE INDEX producto_etiquetas_etiqueta_idx ON producto_etiquetas (etiqueta_id);

-- Down Migration

DROP TABLE producto_etiquetas;
DROP TABLE etiquetas;
