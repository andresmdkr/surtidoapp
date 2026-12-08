-- Up Migration

-- Ubicación de cada comercio en el mapa (se busca por la dirección o la corrige la persona arrastrando el pin).
-- Las dos coordenadas van juntas: o están las dos o no está ninguna.
ALTER TABLE comercios
  ADD COLUMN latitud           NUMERIC(9,6),
  ADD COLUMN longitud          NUMERIC(9,6),
  ADD COLUMN ubicacion_origen  VARCHAR(10),
  ADD CONSTRAINT comercios_ubicacion_ck CHECK (
    (latitud IS NULL) = (longitud IS NULL)
    AND (latitud IS NULL OR (latitud BETWEEN -90 AND 90 AND longitud BETWEEN -180 AND 180))
    AND (ubicacion_origen IS NULL OR ubicacion_origen IN ('automatica', 'manual'))
    AND ((latitud IS NULL) = (ubicacion_origen IS NULL))
  );

-- Punto de salida del reparto: el depósito de la distribuidora.
ALTER TABLE distribuidoras
  ADD COLUMN latitud   NUMERIC(9,6),
  ADD COLUMN longitud  NUMERIC(9,6),
  ADD CONSTRAINT distribuidoras_ubicacion_ck CHECK (
    (latitud IS NULL) = (longitud IS NULL)
    AND (latitud IS NULL OR (latitud BETWEEN -90 AND 90 AND longitud BETWEEN -180 AND 180))
  );

-- Reparto: el orden de la parada en el recorrido del día, cuándo salió a reparto y cuándo se avisó que es el próximo.
ALTER TABLE pedidos
  ADD COLUMN orden_reparto        INTEGER CHECK (orden_reparto IS NULL OR orden_reparto > 0),
  ADD COLUMN salio_a_reparto_en   TIMESTAMPTZ,
  ADD COLUMN proximo_avisado_en   TIMESTAMPTZ;

-- Down Migration

ALTER TABLE pedidos DROP COLUMN proximo_avisado_en, DROP COLUMN salio_a_reparto_en, DROP COLUMN orden_reparto;
ALTER TABLE distribuidoras DROP CONSTRAINT distribuidoras_ubicacion_ck, DROP COLUMN longitud, DROP COLUMN latitud;
ALTER TABLE comercios DROP CONSTRAINT comercios_ubicacion_ck, DROP COLUMN ubicacion_origen, DROP COLUMN longitud, DROP COLUMN latitud;
