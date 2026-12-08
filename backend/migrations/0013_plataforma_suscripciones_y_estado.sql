-- Up Migration

-- ---------------------------------------------------------------------------------------------------------------
-- Plataforma (el "dueño" de SurtidoAPP): su propia "distribuidora" interna, sin datos de negocio, a la que
-- pertenece el usuario de rol `dueno`. Así el dueño usa la misma autenticación que todos, pero no ve ni toca
-- ningún dato de las distribuidoras clientes.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE distribuidoras
  ADD COLUMN es_plataforma BOOLEAN NOT NULL DEFAULT FALSE,
  -- Estado del servicio: `suspendida` (por ejemplo, falta de pago) y `baja` cortan el acceso de todos sus usuarios.
  ADD COLUMN estado VARCHAR(12) NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'suspendida', 'baja')),
  ADD COLUMN estado_motivo TEXT,
  ADD COLUMN estado_cambiado_en TIMESTAMPTZ,
  -- Suscripción (lo que la distribuidora le paga a SurtidoAPP).
  ADD COLUMN plan_id INTEGER,
  ADD COLUMN precio_mensual NUMERIC(12,2) CHECK (precio_mensual IS NULL OR precio_mensual >= 0),
  ADD COLUMN dia_vencimiento SMALLINT NOT NULL DEFAULT 10 CHECK (dia_vencimiento BETWEEN 1 AND 28),
  ADD COLUMN servicio_desde DATE NOT NULL DEFAULT CURRENT_DATE,
  -- Facturación por delegación en ARCA: cuándo se comprobó que la distribuidora delegó el servicio al proveedor.
  ADD COLUMN arca_delegacion_verificada_en TIMESTAMPTZ;
CREATE UNIQUE INDEX distribuidoras_una_plataforma ON distribuidoras (es_plataforma) WHERE es_plataforma;
CREATE INDEX distribuidoras_estado_idx ON distribuidoras (estado);

-- Nuevo rol: el dueño de la aplicación.
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'vendedor', 'repartidor', 'comercio', 'dueno'));

-- El rol `dueno` solo existe en la plataforma, y la plataforma solo tiene dueños: ninguna distribuidora cliente
-- puede crear (ni escalar a) un dueño, aunque tuviera un error en la aplicación.
CREATE FUNCTION validar_rol_dueno() RETURNS TRIGGER AS $$
DECLARE
  plataforma BOOLEAN;
BEGIN
  SELECT es_plataforma INTO plataforma FROM distribuidoras WHERE id = NEW.distribuidora_id;
  IF NEW.rol = 'dueno' AND NOT plataforma THEN
    RAISE EXCEPTION 'El rol dueno solo puede pertenecer a la plataforma' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.rol <> 'dueno' AND plataforma THEN
    RAISE EXCEPTION 'La plataforma solo puede tener usuarios con rol dueno' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER usuarios_rol_dueno BEFORE INSERT OR UPDATE OF rol, distribuidora_id ON usuarios
  FOR EACH ROW EXECUTE FUNCTION validar_rol_dueno();

-- ---------------------------------------------------------------------------------------------------------------
-- Planes y cobros del servicio
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE planes (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre          VARCHAR(60) NOT NULL UNIQUE,
  descripcion     TEXT,
  precio_mensual  NUMERIC(12,2) NOT NULL CHECK (precio_mensual >= 0),
  activo          BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER planes_actualizado BEFORE UPDATE ON planes FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();
ALTER TABLE distribuidoras ADD CONSTRAINT distribuidoras_plan_fk FOREIGN KEY (plan_id) REFERENCES planes (id);

-- Una cuota por distribuidora y por mes. El importe queda congelado al emitirla: cambiar el precio del plan después
-- no altera lo ya facturado.
CREATE TABLE cobros_plataforma (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id  INTEGER NOT NULL REFERENCES distribuidoras(id),
  periodo           CHAR(7) NOT NULL CHECK (periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  concepto          TEXT NOT NULL,
  importe           NUMERIC(12,2) NOT NULL CHECK (importe >= 0),
  emitido_en        DATE NOT NULL DEFAULT CURRENT_DATE,
  fecha_vencimiento DATE NOT NULL,
  estado            VARCHAR(10) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagado', 'anulado')),
  pagado_en         TIMESTAMPTZ,
  medio_pago        VARCHAR(20) CHECK (medio_pago IN ('efectivo', 'transferencia', 'mercado_pago', 'otro')),
  referencia        VARCHAR(100),
  registrado_por    INTEGER REFERENCES usuarios(id),
  anulado_motivo    TEXT,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (distribuidora_id, periodo),
  CHECK ((estado = 'pagado') = (pagado_en IS NOT NULL)),
  CHECK ((estado = 'anulado') = (anulado_motivo IS NOT NULL))
);
CREATE INDEX cobros_plataforma_estado_idx ON cobros_plataforma (estado, fecha_vencimiento);

-- ---------------------------------------------------------------------------------------------------------------
-- Token de ARCA por CERTIFICADO (no por distribuidora): con la delegación, un solo certificado factura por
-- muchas distribuidoras y ARCA entrega un único token vigente por certificado y servicio. Es solo una caché.
-- ---------------------------------------------------------------------------------------------------------------
DELETE FROM arca_tokens;
ALTER TABLE arca_tokens DROP CONSTRAINT arca_tokens_pkey;
ALTER TABLE arca_tokens DROP COLUMN distribuidora_id;
ALTER TABLE arca_tokens ADD COLUMN huella VARCHAR(64) NOT NULL;
ALTER TABLE arca_tokens ADD PRIMARY KEY (huella, servicio, ambiente);

-- Down Migration

DELETE FROM arca_tokens;
ALTER TABLE arca_tokens DROP CONSTRAINT arca_tokens_pkey;
ALTER TABLE arca_tokens DROP COLUMN huella;
ALTER TABLE arca_tokens ADD COLUMN distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id);
ALTER TABLE arca_tokens ADD PRIMARY KEY (distribuidora_id, servicio, ambiente);
DROP TABLE cobros_plataforma;
ALTER TABLE distribuidoras DROP CONSTRAINT distribuidoras_plan_fk;
DROP TABLE planes;
DROP TRIGGER usuarios_rol_dueno ON usuarios;
DROP FUNCTION validar_rol_dueno();
DELETE FROM usuarios WHERE rol = 'dueno';
ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'vendedor', 'repartidor', 'comercio'));
DROP INDEX distribuidoras_estado_idx;
DROP INDEX distribuidoras_una_plataforma;
DELETE FROM distribuidoras WHERE es_plataforma;
ALTER TABLE distribuidoras
  DROP COLUMN arca_delegacion_verificada_en, DROP COLUMN servicio_desde, DROP COLUMN dia_vencimiento,
  DROP COLUMN precio_mensual, DROP COLUMN plan_id, DROP COLUMN estado_cambiado_en, DROP COLUMN estado_motivo,
  DROP COLUMN estado, DROP COLUMN es_plataforma;
