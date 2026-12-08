import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app.js';
import { crearEntorno, type Entorno } from './ayudantes.js';

let e: Entorno;
let carpeta: string;
let app: ReturnType<typeof crearApp>;

beforeAll(async () => {
  e = await crearEntorno();
  carpeta = mkdtempSync(path.join(tmpdir(), 'marquez-web-'));
  mkdirSync(path.join(carpeta, 'assets'));
  mkdirSync(path.join(carpeta, 'icons'));
  writeFileSync(path.join(carpeta, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  writeFileSync(path.join(carpeta, 'assets', 'app-abc123.js'), 'console.log("app");'.repeat(200));
  writeFileSync(path.join(carpeta, 'sw.js'), 'self.addEventListener("fetch",()=>{});');
  writeFileSync(path.join(carpeta, 'manifest.webmanifest'), '{"name":"Distribuidora Marquez"}');
  writeFileSync(path.join(carpeta, '.secreto'), 'no se debe servir');
  app = crearApp({ pool: e.pool, corsOrigin: 'http://localhost:5173', directorioFrontend: carpeta, directorioSubidas: carpeta });
});
afterAll(async () => {
  rmSync(carpeta, { recursive: true, force: true });
  await e.cerrar();
});

describe('la aplicación web servida por el mismo servidor', () => {
  it('la raíz y cualquier pantalla devuelven la aplicación, sin guardarla en caché', async () => {
    for (const ruta of ['/', '/pedidos', '/pedidos/123', '/cobranzas/5', '/login']) {
      const res = await request(app).get(ruta);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('<div id="root">');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('los archivos con hash se guardan un año; el service worker y el manifiesto, nunca', async () => {
    expect((await request(app).get('/assets/app-abc123.js')).headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const sw = await request(app).get('/sw.js');
    expect(sw.status).toBe(200);
    expect(sw.headers['cache-control']).toBe('no-cache');
    expect(sw.headers['service-worker-allowed']).toBe('/');
    expect((await request(app).get('/manifest.webmanifest')).headers['cache-control']).toBe('no-cache');
  });

  it('un archivo que no existe es 404 (no la aplicación) y los archivos ocultos no se sirven', async () => {
    expect((await request(app).get('/assets/no-existe.js')).status).toBe(404);
    expect((await request(app).get('/icons/nada.png')).status).toBe(404);
    expect((await request(app).get('/.secreto')).text).not.toContain('no se debe servir'); // el archivo oculto no se filtra
  });

  it('la API y lo del servidor no se confunden con pantallas', async () => {
    const api = await request(app).get('/api/no-existe');
    expect(api.status).toBe(404);
    expect(api.headers['content-type']).toContain('application/json');
    expect((await request(app).get('/api/pedidos')).status).toBe(401); // sigue exigiendo sesión
    expect((await request(app).get('/salud')).body).toMatchObject({ estado: 'ok' });
    expect((await request(app).get('/uploads/nada.png')).status).toBe(404);
    expect((await request(app).post('/pedidos')).status).toBe(404); // solo las lecturas devuelven la aplicación
  });

  it('manda las cabeceras de seguridad, permite el WebSocket propio y comprime', async () => {
    const res = await request(app).get('/').set('Accept-Encoding', 'gzip');
    const csp = res.headers['content-security-policy'] as string;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("script-src 'self'");
    // Solo se suma lo que necesita Google Maps.
    expect(csp).toContain("script-src 'self' https://maps.googleapis.com");
    expect(csp).toContain('https://maps.gstatic.com');
    expect(csp).not.toContain("'unsafe-eval'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect((await request(app).get('/assets/app-abc123.js').set('Accept-Encoding', 'gzip')).headers['content-encoding']).toBe('gzip');
  });

  it('sin la aplicación construida, no interfiere con la API', async () => {
    const sinWeb = crearApp({ pool: e.pool, corsOrigin: 'http://localhost:5173', directorioFrontend: path.join(carpeta, 'inexistente') });
    expect((await request(sinWeb).get('/')).status).toBe(404);
    expect((await request(sinWeb).get('/salud')).status).toBe(200);
  });
});
