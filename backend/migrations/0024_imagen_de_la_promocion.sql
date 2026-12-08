-- Up Migration

-- Una imagen para la promoción (por ejemplo, el afiche de «Semana de las gaseosas»): es lo que ve el comercio en su inicio.
-- Las ofertas de un mismo lote comparten la imagen. Se guarda en la base como las fotos de los productos.
ALTER TABLE promociones ADD COLUMN imagen_url TEXT;

-- Down Migration

ALTER TABLE promociones DROP COLUMN imagen_url;
