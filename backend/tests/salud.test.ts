import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app.js';
import { migrar } from '../src/db/migrar.js';
import { crearPool, type Pool } from '../src/db/pool.js';
import { prepararBaseVacia } from './ayudantes.js';

describe('GET /salud', () => {
  let pool: Pool;

  beforeAll(async () => {
    const url = await prepararBaseVacia();
    await migrar(url);
    pool = crearPool(url);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('responde ok cuando la base está disponible', async () => {
    const res = await request(crearApp({ pool, corsOrigin: 'http://localhost:5173' })).get('/salud');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ estado: 'ok', baseDeDatos: 'ok' });
  });

  it('responde 503 cuando no hay conexión con la base', async () => {
    const sinBase = crearPool('postgresql://nadie:nada@127.0.0.1:1/ninguna');
    const res = await request(crearApp({ pool: sinBase, corsOrigin: '*' })).get('/salud');
    await sinBase.end();
    expect(res.status).toBe(503);
    expect(res.body.baseDeDatos).toBe('error');
  });

  it('devuelve 404 en JSON para rutas inexistentes y no revela el framework', async () => {
    const res = await request(crearApp({ pool, corsOrigin: '*', directorioFrontend: null })).get('/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ codigo: 'RUTA_NO_ENCONTRADA', mensaje: 'Recurso no encontrado' });
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
