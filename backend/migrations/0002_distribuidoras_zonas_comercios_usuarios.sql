-- Up Migration

-- Convención multi-distribuidora: cada tabla de negocio lleva distribuidora_id y declara
-- UNIQUE (id, distribuidora_id). Las tablas hijas referencian ese par con una clave foránea
-- compuesta, así la base misma impide mezclar datos de dos distribuidoras.

CREATE TABLE distribuidoras (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre            VARCHAR(100) NOT NULL,
  razon_social      VARCHAR(150),
  cuit              VARCHAR(13),
  condicion_iva     VARCHAR(30) CHECK (condicion_iva IN
                      ('responsable_inscripto', 'monotributo', 'exento', 'consumidor_final')),
  domicilio         VARCHAR(200),
  inicio_actividades DATE,
  punto_venta       INTEGER CHECK (punto_venta BETWEEN 1 AND 99999),
  -- Ambiente de ARCA: se arranca siempre en homologación (pruebas).
  ambiente_arca     VARCHAR(15) NOT NULL DEFAULT 'homologacion'
                      CHECK (ambiente_arca IN ('homologacion', 'produccion')),
  -- Referencia al certificado digital (el archivo vive fuera de la base y del repositorio).
  certificado_ref   TEXT,
  -- Días de plazo para pagar un pedido entregado. Valor provisorio hasta definir la política.
  plazo_pago_dias   INTEGER NOT NULL DEFAULT 7 CHECK (plazo_pago_dias >= 0),
  activo            BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE zonas (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  nombre           VARCHAR(60) NOT NULL,
  -- Días de entrega ISO: 1 = lunes … 7 = domingo.
  dias_entrega     SMALLINT[] NOT NULL DEFAULT '{}'
                     CHECK (dias_entrega <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  UNIQUE (distribuidora_id, nombre)
);

CREATE TABLE comercios (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  zona_id          INTEGER,
  nombre           VARCHAR(100) NOT NULL,
  razon_social     VARCHAR(150),
  cuit             VARCHAR(13),
  condicion_iva    VARCHAR(30) NOT NULL DEFAULT 'consumidor_final'
                     CHECK (condicion_iva IN
                       ('responsable_inscripto', 'monotributo', 'exento', 'consumidor_final')),
  direccion        VARCHAR(200),
  telefono         VARCHAR(30),
  email            CITEXT,
  contacto         VARCHAR(100),
  -- NULL = sin tope; 0 = solo contado; > 0 = deuda máxima permitida.
  limite_credito   NUMERIC(12,2) CHECK (limite_credito IS NULL OR limite_credito >= 0) DEFAULT 0,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  FOREIGN KEY (zona_id, distribuidora_id) REFERENCES zonas (id, distribuidora_id)
);
CREATE INDEX comercios_distribuidora_idx ON comercios (distribuidora_id, activo);
CREATE INDEX comercios_zona_idx ON comercios (zona_id);
CREATE INDEX comercios_nombre_trgm_idx ON comercios USING gin (nombre gin_trgm_ops);

CREATE TABLE usuarios (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  comercio_id      INTEGER,
  nombre           VARCHAR(100) NOT NULL,
  email            CITEXT NOT NULL UNIQUE,
  password_hash    TEXT NOT NULL,
  rol              VARCHAR(20) NOT NULL CHECK (rol IN ('admin', 'vendedor', 'repartidor', 'comercio')),
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  ultimo_acceso_en TIMESTAMPTZ,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  -- Un usuario "comercio" pertenece a un comercio; los demás roles, a ninguno.
  CHECK ((rol = 'comercio') = (comercio_id IS NOT NULL)),
  FOREIGN KEY (comercio_id, distribuidora_id) REFERENCES comercios (id, distribuidora_id)
);
CREATE INDEX usuarios_comercio_idx ON usuarios (comercio_id);

CREATE TRIGGER distribuidoras_actualizado BEFORE UPDATE ON distribuidoras
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();
CREATE TRIGGER zonas_actualizado BEFORE UPDATE ON zonas
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();
CREATE TRIGGER comercios_actualizado BEFORE UPDATE ON comercios
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();
CREATE TRIGGER usuarios_actualizado BEFORE UPDATE ON usuarios
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();

-- Down Migration

DROP TABLE usuarios;
DROP TABLE comercios;
DROP TABLE zonas;
DROP TABLE distribuidoras;
