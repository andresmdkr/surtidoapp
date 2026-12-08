-- Up Migration

-- Facturas y notas de crédito electrónicas (ARCA, WSFE).
CREATE TABLE facturas (
  id                       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distribuidora_id         INTEGER NOT NULL REFERENCES distribuidoras(id),
  pedido_id                INTEGER NOT NULL,
  tipo                     VARCHAR(2) NOT NULL CHECK (tipo IN ('A', 'B', 'C')),
  es_nota_credito          BOOLEAN NOT NULL DEFAULT FALSE,
  factura_asociada_id      INTEGER REFERENCES facturas(id),  -- la factura que anula una nota de crédito
  ambiente                 VARCHAR(15) NOT NULL DEFAULT 'homologacion'
                             CHECK (ambiente IN ('homologacion', 'produccion')),
  punto_venta              INTEGER NOT NULL CHECK (punto_venta BETWEEN 1 AND 99999),
  numero                   INTEGER CHECK (numero > 0),
  fecha_emision            DATE,
  cae                      VARCHAR(20),
  cae_vencimiento          DATE,
  -- Datos del receptor tal como estaban al emitir (no cambian si el comercio se edita después).
  receptor_cuit            VARCHAR(13),
  receptor_razon_social    VARCHAR(150),
  receptor_condicion_iva   VARCHAR(30),
  receptor_domicilio       VARCHAR(200),
  importe_neto             NUMERIC(12,2) NOT NULL CHECK (importe_neto >= 0),
  importe_iva              NUMERIC(12,2) NOT NULL CHECK (importe_iva >= 0),
  importe_total            NUMERIC(12,2) NOT NULL CHECK (importe_total >= 0),
  fecha_vencimiento_pago   DATE,
  estado                   VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                             CHECK (estado IN ('pendiente', 'emitida', 'error')),
  error_detalle            TEXT,
  pdf_url                  TEXT,
  creado_en                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, distribuidora_id),
  CHECK (importe_total = importe_neto + importe_iva),
  CHECK (estado <> 'emitida' OR (numero IS NOT NULL AND cae IS NOT NULL AND cae_vencimiento IS NOT NULL
                                 AND fecha_emision IS NOT NULL)),
  CHECK (es_nota_credito = (factura_asociada_id IS NOT NULL)),
  FOREIGN KEY (pedido_id, distribuidora_id) REFERENCES pedidos (id, distribuidora_id)
);
-- La numeración de ARCA es correlativa por ambiente, punto de venta, tipo y clase de comprobante.
CREATE UNIQUE INDEX facturas_numeracion_unica
  ON facturas (distribuidora_id, ambiente, punto_venta, tipo, es_nota_credito, numero)
  WHERE numero IS NOT NULL;
-- Un pedido tiene como máximo una factura vigente (las que dieron error se pueden reintentar).
CREATE UNIQUE INDEX facturas_una_por_pedido
  ON facturas (pedido_id) WHERE NOT es_nota_credito AND estado <> 'error';
CREATE INDEX facturas_estado_idx ON facturas (distribuidora_id, estado, creado_en DESC);

CREATE TRIGGER facturas_actualizado BEFORE UPDATE ON facturas
  FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();

-- Desglose de IVA por alícuota (lo exige el web service de ARCA).
CREATE TABLE factura_iva (
  factura_id      INTEGER NOT NULL REFERENCES facturas(id),
  alicuota        NUMERIC(4,2) NOT NULL,
  base_imponible  NUMERIC(12,2) NOT NULL CHECK (base_imponible >= 0),
  importe         NUMERIC(12,2) NOT NULL CHECK (importe >= 0),
  PRIMARY KEY (factura_id, alicuota)
);

ALTER TABLE movimientos_cuenta ADD FOREIGN KEY (factura_id) REFERENCES facturas(id);

-- Down Migration

ALTER TABLE movimientos_cuenta DROP CONSTRAINT movimientos_cuenta_factura_id_fkey;
DROP TABLE factura_iva;
DROP TABLE facturas;
