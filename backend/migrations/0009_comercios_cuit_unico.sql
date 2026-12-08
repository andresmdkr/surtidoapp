-- Up Migration

-- Un mismo CUIT no puede estar dado de alta dos veces en la misma distribuidora
-- (los comercios sin CUIT, por ejemplo consumidores finales, quedan fuera de la regla).
CREATE UNIQUE INDEX comercios_cuit_unico ON comercios (distribuidora_id, cuit) WHERE cuit IS NOT NULL;

-- Down Migration

DROP INDEX comercios_cuit_unico;
