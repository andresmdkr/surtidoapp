-- Up Migration

CREATE TABLE pagos (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id  INTEGER NOT NULL REFERENCES distribuidoras(id),
  comercio_id       INTEGER NOT NULL,
  monto             NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  medio             VARCHAR(20) NOT NULL
                      CHECK (medio IN ('efectivo', 'transferencia', 'mercado_pago', 'otro')),
  referencia        VARCHAR(100),
  usuario_id        INTEGER,
  -- Los pagos no se borran: si se cargó mal, se anula y queda el rastro.
  anulado           BOOLEAN NOT NULL DEFAULT FALSE,
  anulado_en        TIMESTAMPTZ,
  anulado_por       INTEGER,
  motivo_anulacion  TEXT,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  CHECK (anulado = (anulado_en IS NOT NULL)),
  FOREIGN KEY (comercio_id, distribuidora_id) REFERENCES comercios (id, distribuidora_id),
  FOREIGN KEY (usuario_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id),
  FOREIGN KEY (anulado_por, distribuidora_id) REFERENCES usuarios (id, distribuidora_id)
);
CREATE INDEX pagos_comercio_idx ON pagos (comercio_id, creado_en DESC);

-- Libro de cuenta corriente: cada pedido entregado es un débito (lo que el comercio debe) y cada
-- pago un crédito. El saldo es débitos − créditos. Es de solo escritura: una anulación o un
-- error se corrige con un movimiento nuevo de signo contrario.
CREATE TABLE movimientos_cuenta (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id  INTEGER NOT NULL REFERENCES distribuidoras(id),
  comercio_id       INTEGER NOT NULL,
  tipo              VARCHAR(10) NOT NULL CHECK (tipo IN ('debito', 'credito')),
  origen            VARCHAR(20) NOT NULL
                      CHECK (origen IN ('pedido', 'pago', 'anulacion_pago', 'nota_credito', 'ajuste')),
  importe           NUMERIC(12,2) NOT NULL CHECK (importe > 0),
  pedido_id         INTEGER,
  pago_id           INTEGER,
  factura_id        INTEGER,  -- la clave foránea se agrega en la migración de facturas
  fecha_vencimiento DATE,     -- solo para débitos
  concepto          TEXT,
  usuario_id        INTEGER,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  FOREIGN KEY (comercio_id, distribuidora_id) REFERENCES comercios (id, distribuidora_id),
  FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id),
  FOREIGN KEY (pago_id, distribuidora_id) REFERENCES pagos (id, distribuidora_id),
  FOREIGN KEY (usuario_id, distribuidora_id) REFERENCES usuarios (id, distribuidora_id),
  -- Coherencia entre el origen, el signo y la referencia al documento que lo generó.
  CHECK (
    (origen = 'pedido'         AND tipo = 'debito'  AND pedido_id IS NOT NULL) OR
    (origen = 'pago'           AND tipo = 'credito' AND pago_id IS NOT NULL) OR
    (origen = 'anulacion_pago' AND tipo = 'debito'  AND pago_id IS NOT NULL) OR
    (origen = 'nota_credito'   AND tipo = 'credito' AND factura_id IS NOT NULL) OR
    (origen = 'ajuste')
  ),
  CHECK (tipo = 'debito' OR fecha_vencimiento IS NULL)
);
CREATE INDEX movimientos_cuenta_comercio_idx ON movimientos_cuenta (comercio_id, creado_en);
CREATE UNIQUE INDEX movimientos_cuenta_un_debito_por_pedido
  ON movimientos_cuenta (pedido_id) WHERE origen = 'pedido';
CREATE UNIQUE INDEX movimientos_cuenta_un_credito_por_pago
  ON movimientos_cuenta (pago_id) WHERE origen = 'pago';
CREATE UNIQUE INDEX movimientos_cuenta_una_anulacion_por_pago
  ON movimientos_cuenta (pago_id) WHERE origen = 'anulacion_pago';

CREATE TRIGGER movimientos_cuenta_inmutable BEFORE UPDATE OR DELETE ON movimientos_cuenta
  FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();

-- Imputación de pagos a deudas: permite saber qué está pagado, pendiente y vencido.
-- (El servicio de cobranzas verifica que lo imputado no supere el monto del pago ni el de la deuda.)
CREATE TABLE pago_aplicaciones (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pago_id        INTEGER NOT NULL REFERENCES pagos(id),
  movimiento_id  INTEGER NOT NULL REFERENCES movimientos_cuenta(id),
  importe        NUMERIC(12,2) NOT NULL CHECK (importe > 0),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pago_id, movimiento_id)
);
CREATE INDEX pago_aplicaciones_movimiento_idx ON pago_aplicaciones (movimiento_id);

-- Deudas (pedidos entregados y ajustes) con lo que todavía queda por pagar. Los pagos anulados
-- no cuentan.
CREATE VIEW deudas_pendientes AS
SELECT m.id AS movimiento_id,
       m.distribuidora_id,
       m.comercio_id,
       m.pedido_id,
       m.importe,
       m.fecha_vencimiento,
       m.importe - COALESCE(SUM(a.importe) FILTER (WHERE NOT p.anulado), 0) AS pendiente
FROM movimientos_cuenta m
LEFT JOIN pago_aplicaciones a ON a.movimiento_id = m.id
LEFT JOIN pagos p ON p.id = a.pago_id
WHERE m.tipo = 'debito' AND m.origen IN ('pedido', 'ajuste')
GROUP BY m.id;

-- Saldo y deuda vencida por comercio (todos los comercios, incluso los sin movimientos).
CREATE VIEW saldos_comercio AS
WITH saldo AS (
  SELECT c.id AS comercio_id,
         c.distribuidora_id,
         COALESCE(SUM(CASE WHEN m.tipo = 'debito' THEN m.importe ELSE -m.importe END), 0) AS saldo
  FROM comercios c
  LEFT JOIN movimientos_cuenta m ON m.comercio_id = c.id
  GROUP BY c.id
),
vencido AS (
  SELECT comercio_id, SUM(pendiente) AS vencido
  FROM deudas_pendientes
  WHERE pendiente > 0 AND fecha_vencimiento < CURRENT_DATE
  GROUP BY comercio_id
)
SELECT s.comercio_id,
       s.distribuidora_id,
       s.saldo,
       LEAST(GREATEST(s.saldo, 0), COALESCE(v.vencido, 0)) AS vencido
FROM saldo s
LEFT JOIN vencido v ON v.comercio_id = s.comercio_id;

-- Down Migration

DROP VIEW saldos_comercio;
DROP VIEW deudas_pendientes;
DROP TABLE pago_aplicaciones;
DROP TABLE movimientos_cuenta;
DROP TABLE pagos;
