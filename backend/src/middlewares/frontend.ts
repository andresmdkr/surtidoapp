import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';

/** Rutas que pertenecen al servidor y nunca deben devolver la página de la aplicación. */
const RUTAS_DEL_SERVIDOR = /^\/(api|uploads|socket\.io|salud)(\/|$)/;

/**
 * Sirve la aplicación web ya construida (`frontend/dist`) desde el mismo servidor de la API. Así el navegador usa un
 * solo origen (la cookie de sesión `SameSite=Strict` funciona igual que en desarrollo, sin CORS) y se publica un solo
 * servicio. Devuelve false si todavía no se construyó el frontend.
 *
 * - Los archivos con hash en el nombre (`/assets/...`) se guardan un año: nunca cambian.
 * - `index.html`, el service worker y el manifiesto no se guardan: así cada publicación nueva llega enseguida.
 * - Cualquier otra ruta que no sea de la API devuelve `index.html` (la aplicación resuelve la ruta).
 */
export function servirFrontend(app: Express, directorio: string): boolean {
  const indice = path.join(directorio, 'index.html');
  if (!existsSync(indice)) return false;

  app.use(
    express.static(directorio, {
      index: false,
      dotfiles: 'deny',
      setHeaders: (res, archivo) => {
        const nombre = path.basename(archivo);
        if (archivo.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else if (nombre === 'sw.js') {
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Service-Worker-Allowed', '/');
        } else res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.get('/{*ruta}', (req, res, next) => {
    if (RUTAS_DEL_SERVIDOR.test(req.path) || path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indice);
  });
  return true;
}
