-- Up Migration

-- Token de acceso a los web services de ARCA (WSAA). ARCA entrega UN solo token vigente por certificado y
-- servicio (dura 12 horas) y rechaza pedir otro mientras haya uno válido: por eso se guarda y se reutiliza.
CREATE TABLE arca_tokens (
  distribuidora_id INTEGER NOT NULL REFERENCES distribuidoras(id),
  servicio         VARCHAR(20) NOT NULL,
  ambiente         VARCHAR(15) NOT NULL CHECK (ambiente IN ('homologacion', 'produccion')),
  token            TEXT NOT NULL,
  sign             TEXT NOT NULL,
  expira_en        TIMESTAMPTZ NOT NULL,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (distribuidora_id, servicio, ambiente)
);

-- Comprobantes emitidos con el emisor simulado (desarrollo y demostración sin conexión a ARCA): llevan su propia
-- numeración para no mezclarse con la de homologación.
ALTER TABLE facturas DROP CONSTRAINT facturas_ambiente_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_ambiente_check CHECK (ambiente IN ('simulado', 'homologacion', 'produccion'));

-- Down Migration

DELETE FROM facturas WHERE ambiente = 'simulado';
ALTER TABLE facturas DROP CONSTRAINT facturas_ambiente_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_ambiente_check CHECK (ambiente IN ('homologacion', 'produccion'));
DROP TABLE arca_tokens;
