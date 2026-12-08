-- Up Migration

-- Las imágenes de los productos se guardan en la base de datos (y no en una carpeta del servidor): en un servicio con
-- disco efímero (como el plan gratuito de Render) los archivos se pierden en cada reinicio o despliegue, mientras que la
-- base se conserva y entra en los respaldos. El nombre es aleatorio (no adivinable) y es el mismo que ya usaba la URL.
CREATE TABLE imagenes_producto (
  nombre            TEXT PRIMARY KEY CHECK (nombre ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  distribuidora_id  INTEGER NOT NULL REFERENCES distribuidoras(id),
  tipo              VARCHAR(20) NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp')),
  datos             BYTEA NOT NULL CHECK (octet_length(datos) BETWEEN 1 AND 2097152),
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX imagenes_producto_distribuidora_idx ON imagenes_producto (distribuidora_id);

-- Down Migration

DROP TABLE imagenes_producto;
