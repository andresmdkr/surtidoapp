-- Up Migration

CREATE TABLE notificaciones (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  tipo        VARCHAR(40) NOT NULL,
  titulo      VARCHAR(150) NOT NULL,
  mensaje     TEXT,
  link        VARCHAR(200),
  leida       BOOLEAN NOT NULL DEFAULT FALSE,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX notificaciones_usuario_idx ON notificaciones (usuario_id, leida, creado_en DESC);

-- Suscripciones de notificaciones push (Web Push) de la PWA.
CREATE TABLE push_suscripciones (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  user_agent  TEXT,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX push_suscripciones_usuario_idx ON push_suscripciones (usuario_id);

-- Tokens de renovación de sesión. Se guarda solo el hash del token.
CREATE TABLE refresh_tokens (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  token_hash  TEXT NOT NULL UNIQUE,
  expira_en   TIMESTAMPTZ NOT NULL,
  revocado_en TIMESTAMPTZ,
  user_agent  TEXT,
  ip          INET,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX refresh_tokens_usuario_idx ON refresh_tokens (usuario_id);

-- Recuperación de contraseña. Se guarda solo el hash del token.
CREATE TABLE password_resets (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  token_hash  TEXT NOT NULL UNIQUE,
  expira_en   TIMESTAMPTZ NOT NULL,
  usado_en    TIMESTAMPTZ,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX password_resets_usuario_idx ON password_resets (usuario_id);

-- Registro de auditoría de acciones sensibles. Solo se agrega.
CREATE TABLE auditoria (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id INTEGER REFERENCES distribuidoras(id),
  usuario_id       INTEGER REFERENCES usuarios(id),
  accion           VARCHAR(60) NOT NULL,
  entidad          VARCHAR(40) NOT NULL,
  entidad_id       INTEGER,
  datos            JSONB,
  ip               INET,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX auditoria_entidad_idx ON auditoria (distribuidora_id, entidad, entidad_id);
CREATE INDEX auditoria_fecha_idx ON auditoria (distribuidora_id, creado_en DESC);
CREATE TRIGGER auditoria_inmutable BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();

-- Down Migration

DROP TABLE auditoria;
DROP TABLE password_resets;
DROP TABLE refresh_tokens;
DROP TABLE push_suscripciones;
DROP TABLE notificaciones;
