import { describe, expect, it, vi } from 'vitest';
import { alExpirarLaSesion, ErrorApi, fijarTokenAcceso, pedir, renovarSesion } from '../src/api/cliente';
import { errorApi, instalarServidorFalso, json } from './servidor-falso';

describe('cliente de la API', () => {
  it('manda el token de acceso en la cabecera Authorization', async () => {
    fijarTokenAcceso('mi-token');
    const { llamadas } = instalarServidorFalso({ 'GET /datos': () => json({ ok: true }) });
    expect(await pedir('/datos')).toEqual({ ok: true });
    expect(llamadas[0]?.autorizacion).toBe('Bearer mi-token');
  });

  it('convierte las respuestas de error en ErrorApi con código, mensaje y detalles', async () => {
    instalarServidorFalso({
      'POST /datos': () =>
        json({ error: { codigo: 'DATOS_INVALIDOS', mensaje: 'Datos inválidos', detalles: [{ campo: 'email', mensaje: 'No es válido' }] } }, 400),
    });
    const error = await pedir('/datos', { metodo: 'POST', cuerpo: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorApi);
    expect(error).toMatchObject({ estado: 400, codigo: 'DATOS_INVALIDOS', detalles: [{ campo: 'email' }] });
  });

  it('avisa con SIN_CONEXION cuando no hay red', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(pedir('/datos')).rejects.toMatchObject({ codigo: 'SIN_CONEXION', estado: 0 });
  });

  it('si el token venció, renueva la sesión y reintenta la petición una vez', async () => {
    fijarTokenAcceso('vencido');
    let intentos = 0;
    const { llamadas } = instalarServidorFalso({
      'GET /datos': (_c, cab) => {
        intentos++;
        return cab.get('Authorization') === 'Bearer nuevo' ? json({ ok: true }) : errorApi(401, 'NO_AUTENTICADO');
      },
      'POST /auth/refresh': () => json({ accessToken: 'nuevo' }),
    });
    expect(await pedir('/datos')).toEqual({ ok: true });
    expect(intentos).toBe(2);
    expect(llamadas.filter((l) => l.ruta === '/auth/refresh')).toHaveLength(1);
  });

  it('varias peticiones que vencen a la vez comparten UNA sola renovación', async () => {
    fijarTokenAcceso('vencido');
    const { llamadas } = instalarServidorFalso({
      'GET /a': (_c, cab) => (cab.get('Authorization') === 'Bearer nuevo' ? json({ a: 1 }) : errorApi(401, 'NO_AUTENTICADO')),
      'GET /b': (_c, cab) => (cab.get('Authorization') === 'Bearer nuevo' ? json({ b: 2 }) : errorApi(401, 'NO_AUTENTICADO')),
      'GET /c': (_c, cab) => (cab.get('Authorization') === 'Bearer nuevo' ? json({ c: 3 }) : errorApi(401, 'NO_AUTENTICADO')),
      'POST /auth/refresh': async () => {
        await new Promise((r) => setTimeout(r, 20));
        return json({ accessToken: 'nuevo' });
      },
    });
    const resultados = await Promise.all([pedir('/a'), pedir('/b'), pedir('/c')]);
    expect(resultados).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }]);
    // El servidor usa tokens de renovación de un solo uso: dos renovaciones a la vez cerrarían la sesión.
    expect(llamadas.filter((l) => l.ruta === '/auth/refresh')).toHaveLength(1);
  });

  it('dos llamadas directas a renovarSesion comparten la misma petición', async () => {
    const { llamadas } = instalarServidorFalso({ 'POST /auth/refresh': () => json({ accessToken: 'x' }) });
    const [a, b] = await Promise.all([renovarSesion(), renovarSesion()]);
    expect([a, b]).toEqual([true, true]);
    expect(llamadas).toHaveLength(1);
    // Terminada la renovación, la siguiente sí hace una petición nueva.
    await renovarSesion();
    expect(llamadas).toHaveLength(2);
  });

  it('si no se puede renovar, avisa que la sesión expiró y devuelve el error', async () => {
    fijarTokenAcceso('vencido');
    const expiro = vi.fn();
    alExpirarLaSesion(expiro);
    instalarServidorFalso({
      'GET /datos': () => errorApi(401, 'NO_AUTENTICADO'),
      'POST /auth/refresh': () => errorApi(401, 'SESION_INVALIDA'),
    });
    await expect(pedir('/datos')).rejects.toMatchObject({ estado: 401, codigo: 'NO_AUTENTICADO' });
    expect(expiro).toHaveBeenCalledTimes(1);
  });

  it('no intenta renovar cuando el 401 es por credenciales incorrectas ni cuando se pide "sinRenovar"', async () => {
    const { llamadas } = instalarServidorFalso({
      'POST /auth/login': () => errorApi(401, 'CREDENCIALES_INVALIDAS'),
      'GET /datos': () => errorApi(401, 'NO_AUTENTICADO'),
    });
    await expect(pedir('/auth/login', { metodo: 'POST', cuerpo: {}, sinRenovar: true })).rejects.toMatchObject({ codigo: 'CREDENCIALES_INVALIDAS' });
    await expect(pedir('/datos', { sinRenovar: true })).rejects.toMatchObject({ codigo: 'NO_AUTENTICADO' });
    expect(llamadas.some((l) => l.ruta === '/auth/refresh')).toBe(false);
  });

  it('un 403 (sin permiso) no dispara la renovación de sesión', async () => {
    const { llamadas } = instalarServidorFalso({ 'GET /datos': () => errorApi(403, 'PROHIBIDO') });
    await expect(pedir('/datos')).rejects.toMatchObject({ estado: 403 });
    expect(llamadas).toHaveLength(1);
  });
});
