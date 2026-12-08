import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { crearServicioTokens } from '../src/seguridad/tokens.js';
import {
  conToken,
  crearEntorno,
  insertarUsuario,
  iniciarSesion,
  leerRefresh,
  PASSWORD_DE_PRUEBA,
  type Entorno,
} from './ayudantes.js';

let e: Entorno;
let n = 0;
const emailNuevo = (): string => `prueba${++n}@auth.test`;

beforeAll(async () => {
  e = await crearEntorno();
});
afterAll(async () => {
  await e.cerrar();
});

describe('POST /api/auth/login', () => {
  it('inicia sesión: devuelve el token de acceso y deja el refresh token solo en una cookie segura', async () => {
    const res = await request(e.app).post('/api/auth/login').send({ email: 'admin@marquez.test', password: PASSWORD_DE_PRUEBA });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.usuario).toMatchObject({ email: 'admin@marquez.test', rol: 'admin', comercioId: null, debeCambiarPassword: false });
    // Nada sensible en la respuesta.
    expect(JSON.stringify(res.body)).not.toMatch(/hash|refreshToken|"password"/i);

    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('refresh_token='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/i);
  });

  it('el email no distingue mayúsculas ni espacios', async () => {
    const res = await request(e.app).post('/api/auth/login').send({ email: '  ADMIN@Marquez.Test ', password: PASSWORD_DE_PRUEBA });
    expect(res.status).toBe(200);
  });

  it('responde igual con contraseña incorrecta, email inexistente o usuario inactivo (no revela qué cuentas existen)', async () => {
    const inactivo = emailNuevo();
    await insertarUsuario(e.pool, { email: inactivo, rol: 'admin', activo: false });

    const respuestas = await Promise.all([
      request(e.app).post('/api/auth/login').send({ email: 'admin@marquez.test', password: 'incorrecta1' }),
      request(e.app).post('/api/auth/login').send({ email: 'no.existe@marquez.test', password: 'incorrecta1' }),
      request(e.app).post('/api/auth/login').send({ email: inactivo, password: PASSWORD_DE_PRUEBA }),
    ]);
    for (const res of respuestas) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual(respuestas[0]!.body);
      expect(res.body.error.codigo).toBe('CREDENCIALES_INVALIDAS');
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('valida los datos de entrada', async () => {
    const res = await request(e.app).post('/api/auth/login').send({ email: 'no-es-un-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(res.body.error.detalles.map((d: { campo: string }) => d.campo).sort()).toEqual(['email', 'password']);
  });

  it('rechaza JSON mal formado con un error claro', async () => {
    const res = await request(e.app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('JSON_INVALIDO');
  });

  it('registra en la auditoría los inicios de sesión correctos y los fallidos', async () => {
    const email = emailNuevo();
    const id = await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    await request(e.app).post('/api/auth/login').send({ email, password: 'incorrecta1' });
    await iniciarSesion(e.app, email);
    const { rows } = await e.pool.query('SELECT accion, datos FROM auditoria WHERE usuario_id = $1 ORDER BY id', [id]);
    expect(rows.map((r) => r.accion)).toEqual(['auth.login_fallido', 'auth.login']);
    expect(JSON.stringify(rows)).not.toContain(PASSWORD_DE_PRUEBA);
  });
});

describe('token de acceso', () => {
  it('GET /api/auth/me devuelve el perfil con sus permisos', async () => {
    const s = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const res = await request(e.app).get('/api/auth/me').set(conToken(s.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      rol: 'comercio',
      distribuidora: { nombre: 'Distribuidora Marquez' },
      comercio: { nombre: 'Kiosco Don Pepe' },
    });
    expect(res.body.permisos).toContain('pedidos:crear');
    expect(res.body.permisos).not.toContain('usuarios:gestionar');
    expect(res.body).not.toHaveProperty('password_hash');
  });

  it('rechaza pedidos sin token, con formato incorrecto o con un token cualquiera', async () => {
    for (const cabecera of [undefined, 'Bearer', 'Basic abc', 'Bearer no.es.un.jwt', 'Bearer ']) {
      const peticion = request(e.app).get('/api/auth/me');
      const res = await (cabecera ? peticion.set('Authorization', cabecera) : peticion);
      expect(res.status).toBe(401);
      expect(res.body.error.codigo).toBe('NO_AUTENTICADO');
    }
  });

  const usuarioFalso = { id: 1, distribuidoraId: 1, comercioId: null, rol: 'admin' as const, debeCambiarPassword: false };

  it('rechaza un token vencido', async () => {
    const vencido = await crearServicioTokens(env.JWT_SECRET, 900).firmarAcceso(usuarioFalso, -60);
    const res = await request(e.app).get('/api/auth/me').set(conToken(vencido));
    expect(res.status).toBe(401);
    expect(res.body.error.mensaje).toMatch(/venci/);
  });

  it('rechaza un token firmado con otra clave', async () => {
    const ajeno = await crearServicioTokens('otra-clave-distinta-de-al-menos-32-caracteres!', 900).firmarAcceso(usuarioFalso);
    expect((await request(e.app).get('/api/auth/me').set(conToken(ajeno))).status).toBe(401);
  });

  it('rechaza un token con la firma alterada o con algoritmo "none"', async () => {
    const valido = await crearServicioTokens(env.JWT_SECRET, 900).firmarAcceso(usuarioFalso);
    const [cabecera, cuerpo, firma] = valido.split('.');
    const cuerpoAdmin = Buffer.from(JSON.stringify({ sub: '1', did: 1, rol: 'admin', dcp: false, iss: 'distribuidora-marquez', aud: 'api', exp: 9999999999 })).toString('base64url');
    const alterado = `${cabecera}.${cuerpoAdmin}.${firma}`;
    const sinFirma = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${cuerpoAdmin}.`;
    for (const token of [alterado, sinFirma, `${cabecera}.${cuerpo}.`]) {
      expect((await request(e.app).get('/api/auth/me').set(conToken(token))).status).toBe(401);
    }
  });

  it('rechaza un token con otro emisor o audiencia', async () => {
    const clave = new TextEncoder().encode(env.JWT_SECRET);
    const ahora = Math.floor(Date.now() / 1000);
    const hacer = (iss: string, aud: string): Promise<string> =>
      new SignJWT({ did: 1, rol: 'admin', dcp: false })
        .setProtectedHeader({ alg: 'HS256' }).setSubject('1').setIssuer(iss).setAudience(aud)
        .setIssuedAt(ahora).setExpirationTime(ahora + 900).sign(clave);
    for (const token of [await hacer('otro-sistema', 'api'), await hacer('distribuidora-marquez', 'otra-api')]) {
      expect((await request(e.app).get('/api/auth/me').set(conToken(token))).status).toBe(401);
    }
  });
});

describe('renovación y cierre de sesión', () => {
  it('POST /refresh rota el refresh token y entrega un nuevo token de acceso', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    const res = await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(leerRefresh(res)).not.toBe(s.refresh);
    expect((await request(e.app).get('/api/auth/me').set(conToken(res.body.accessToken))).status).toBe(200);
  });

  it('si se reutiliza un refresh token ya rotado se revoca toda la sesión (señal de robo)', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    const primera = await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    const nuevo = leerRefresh(primera);

    // Un atacante (o una copia vieja) vuelve a usar el token original…
    const reuso = await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    expect(reuso.status).toBe(401);
    expect(reuso.body.error.codigo).toBe('SESION_INVALIDA');

    // …y como consecuencia el token legítimo más nuevo también deja de servir.
    const legitimo = await request(e.app).post('/api/auth/refresh').set('Cookie', `refresh_token=${nuevo}`);
    expect(legitimo.status).toBe(401);
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion = 'auth.refresh_reutilizado' AND usuario_id = $1", [s.usuarioId]);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('rechaza renovar sin cookie, con una cookie inventada o desde otro origen', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    expect((await request(e.app).post('/api/auth/refresh')).status).toBe(401);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', 'refresh_token=inventado')).status).toBe(401);
    const otroOrigen = await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie).set('Origin', 'http://sitio-malicioso.example');
    expect(otroOrigen.status).toBe(403);
    // El origen legítimo sí puede.
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie).set('Origin', 'http://localhost:5173')).status).toBe(200);
  });

  it('rechaza renovar un refresh token vencido', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    await e.pool.query("UPDATE refresh_tokens SET expira_en = NOW() - INTERVAL '1 minute' WHERE usuario_id = $1", [s.usuarioId]);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie)).status).toBe(401);
  });

  it('POST /logout cierra la sesión y es idempotente', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    const salir = await request(e.app).post('/api/auth/logout').set('Cookie', s.cookie);
    expect(salir.status).toBe(204);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', s.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/logout').set('Cookie', s.cookie)).status).toBe(204);
    expect((await request(e.app).post('/api/auth/logout')).status).toBe(204);
  });

  it('cada sesión es independiente: cerrar una no cierra las otras', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const a = await iniciarSesion(e.app, email);
    const b = await iniciarSesion(e.app, email);
    await request(e.app).post('/api/auth/logout').set('Cookie', a.cookie);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', b.cookie)).status).toBe(200);
  });

  it('en la base solo se guarda el hash del refresh token, nunca el token', async () => {
    const s = await iniciarSesion(e.app, 'admin@marquez.test');
    const { rows } = await e.pool.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [s.refresh]);
    expect(rows).toHaveLength(0);
  });
});

describe('cambio de contraseña', () => {
  it('cambia la contraseña, cierra las demás sesiones y abre una nueva', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const vieja = await iniciarSesion(e.app, email);
    const otra = await iniciarSesion(e.app, email);

    const res = await request(e.app)
      .post('/api/auth/cambiar-password')
      .set(conToken(vieja.token))
      .send({ passwordActual: PASSWORD_DE_PRUEBA, passwordNueva: 'NuevaClave2026' });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));

    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', otra.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', `refresh_token=${leerRefresh(res)}`)).status).toBe(200);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(401);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: 'NuevaClave2026' })).status).toBe(200);
  });

  it('exige la contraseña actual correcta y una nueva que cumpla la política y sea distinta', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const s = await iniciarSesion(e.app, email);
    const cambiar = (passwordActual: string, passwordNueva: string) =>
      request(e.app).post('/api/auth/cambiar-password').set(conToken(s.token)).send({ passwordActual, passwordNueva });

    expect((await cambiar('incorrecta1', 'NuevaClave2026')).body.error.codigo).toBe('PASSWORD_ACTUAL_INCORRECTA');
    expect((await cambiar(PASSWORD_DE_PRUEBA, 'corta1')).status).toBe(400);
    expect((await cambiar(PASSWORD_DE_PRUEBA, 'sinnumeroslargo')).status).toBe(400);
    expect((await cambiar(PASSWORD_DE_PRUEBA, '1234567890')).status).toBe(400);
    expect((await cambiar(PASSWORD_DE_PRUEBA, PASSWORD_DE_PRUEBA)).status).toBe(400);
    expect((await request(e.app).post('/api/auth/cambiar-password').send({})).status).toBe(401);
  });

  it('una cuenta con contraseña temporal solo puede cambiarla, ver su perfil o salir', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'admin', debeCambiarPassword: true });
    const s = await iniciarSesion(e.app, email);

    const bloqueado = await request(e.app).get('/api/usuarios').set(conToken(s.token));
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.error.codigo).toBe('DEBE_CAMBIAR_PASSWORD');
    expect((await request(e.app).get('/api/auth/me').set(conToken(s.token))).body.debeCambiarPassword).toBe(true);

    const cambio = await request(e.app)
      .post('/api/auth/cambiar-password')
      .set(conToken(s.token))
      .send({ passwordActual: PASSWORD_DE_PRUEBA, passwordNueva: 'ClaveDefinitiva9' });
    expect(cambio.status).toBe(200);
    expect(cambio.body.usuario.debeCambiarPassword).toBe(false);
    expect((await request(e.app).get('/api/usuarios').set(conToken(cambio.body.accessToken))).status).toBe(200);
  });

  it('limita los intentos fallidos de cambio de contraseña', async () => {
    const app = e.crearApp({ limites: { cambioPassword: { ventanaMs: 60_000, max: 3 } } });
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const s = await iniciarSesion(app, email);
    const intentar = () =>
      request(app).post('/api/auth/cambiar-password').set(conToken(s.token)).send({ passwordActual: 'incorrecta1', passwordNueva: 'NuevaClave2026' });
    for (let i = 0; i < 3; i++) expect((await intentar()).status).toBe(400);
    expect((await intentar()).status).toBe(429);
  });
});

describe('recuperación de contraseña', () => {
  it('responde igual exista o no el email y solo envía correo si existe', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const antes = e.correos.length;
    const existe = await request(e.app).post('/api/auth/olvide-password').send({ email });
    const noExiste = await request(e.app).post('/api/auth/olvide-password').send({ email: 'nadie@auth.test' });
    expect(existe.status).toBe(202);
    expect(noExiste.status).toBe(202);
    expect(noExiste.body).toEqual(existe.body);
    expect(e.correos.slice(antes).map((c) => c.email)).toEqual([email]);
  });

  it('el enlace sirve una sola vez, cambia la contraseña y cierra todas las sesiones', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const sesion = await iniciarSesion(e.app, email);
    await request(e.app).post('/api/auth/olvide-password').send({ email });
    const token = new URL(e.correos.at(-1)!.enlace).searchParams.get('token')!;

    const res = await request(e.app).post('/api/auth/restablecer-password').send({ token, password: 'ClaveRecuperada7' });
    expect(res.status).toBe(200);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: 'ClaveRecuperada7' })).status).toBe(200);

    const segundoUso = await request(e.app).post('/api/auth/restablecer-password').send({ token, password: 'OtraClave88888' });
    expect(segundoUso.status).toBe(400);
    expect(segundoUso.body.error.codigo).toBe('TOKEN_INVALIDO');
  });

  it('rechaza enlaces vencidos, inventados o que no cumplen la política, y un pedido nuevo anula el anterior', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    await request(e.app).post('/api/auth/olvide-password').send({ email });
    const primero = new URL(e.correos.at(-1)!.enlace).searchParams.get('token')!;
    await request(e.app).post('/api/auth/olvide-password').send({ email });
    const segundo = new URL(e.correos.at(-1)!.enlace).searchParams.get('token')!;

    const restablecer = (token: string, password = 'ClaveRecuperada7') =>
      request(e.app).post('/api/auth/restablecer-password').send({ token, password });
    expect((await restablecer(primero)).status).toBe(400); // anulado por el pedido más nuevo
    expect((await restablecer('x'.repeat(40))).status).toBe(400); // inventado
    expect((await restablecer(segundo, 'debil')).status).toBe(400); // política de contraseñas

    await e.pool.query("UPDATE password_resets SET expira_en = NOW() - INTERVAL '1 minute' WHERE usado_en IS NULL");
    expect((await restablecer(segundo)).body.error.codigo).toBe('TOKEN_INVALIDO'); // vencido
  });

  it('en la base solo se guarda el hash del token de recuperación', async () => {
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    await request(e.app).post('/api/auth/olvide-password').send({ email });
    const token = new URL(e.correos.at(-1)!.enlace).searchParams.get('token')!;
    const { rows } = await e.pool.query('SELECT 1 FROM password_resets WHERE token_hash = $1', [token]);
    expect(rows).toHaveLength(0);
  });
});

describe('límite de intentos', () => {
  it('bloquea el login tras varios intentos fallidos de la misma cuenta, pero no cuenta los exitosos', async () => {
    const app = e.crearApp({ limites: { loginPorCuenta: { ventanaMs: 60_000, max: 3 } } });
    const email = emailNuevo();
    await insertarUsuario(e.pool, { email, rol: 'vendedor' });

    // Muchos logins correctos seguidos no gastan el cupo.
    for (let i = 0; i < 5; i++) expect((await request(app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(200);

    for (let i = 0; i < 3; i++) expect((await request(app).post('/api/auth/login').send({ email, password: 'incorrecta1' })).status).toBe(401);
    const bloqueado = await request(app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA });
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body.error.codigo).toBe('DEMASIADOS_INTENTOS');

    // Otra cuenta desde la misma IP no se ve afectada por el límite por cuenta.
    expect((await request(app).post('/api/auth/login').send({ email: 'admin@marquez.test', password: PASSWORD_DE_PRUEBA })).status).toBe(200);
  });

  it('bloquea por IP cuando se prueban muchas cuentas distintas', async () => {
    const app = e.crearApp({ limites: { loginPorIp: { ventanaMs: 60_000, max: 4 } } });
    for (let i = 0; i < 4; i++) {
      expect((await request(app).post('/api/auth/login').send({ email: `x${i}@nadie.test`, password: 'incorrecta1' })).status).toBe(401);
    }
    expect((await request(app).post('/api/auth/login').send({ email: 'otro@nadie.test', password: 'incorrecta1' })).status).toBe(429);
  });

  it('limita los pedidos de recuperación de contraseña', async () => {
    const app = e.crearApp({ limites: { recuperacion: { ventanaMs: 60_000, max: 2 } } });
    const enviar = () => request(app).post('/api/auth/olvide-password').send({ email: 'admin@marquez.test' });
    expect((await enviar()).status).toBe(202);
    expect((await enviar()).status).toBe(202);
    expect((await enviar()).status).toBe(429);
  });
});
