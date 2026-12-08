import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  conToken,
  crearEntorno,
  insertarUsuario,
  iniciarSesion,
  PASSWORD_DE_PRUEBA,
  type Entorno,
  type SesionDePrueba,
} from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let n = 0;
const emailNuevo = (): string => `usuario${++n}@usuarios.test`;

const api = {
  listar: (s: SesionDePrueba, consulta = '') => request(e.app).get(`/api/usuarios${consulta}`).set(conToken(s.token)),
  crear: (s: SesionDePrueba, cuerpo: object) => request(e.app).post('/api/usuarios').set(conToken(s.token)).send(cuerpo),
  editar: (s: SesionDePrueba, id: number, cuerpo: object) => request(e.app).patch(`/api/usuarios/${id}`).set(conToken(s.token)).send(cuerpo),
};

const comercioId = async (nombre: string): Promise<number> =>
  Number((await e.pool.query('SELECT id FROM comercios WHERE nombre = $1', [nombre])).rows[0].id);

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('permisos por rol', () => {
  it('sin sesión, 401', async () => {
    expect((await request(e.app).get('/api/usuarios')).status).toBe(401);
  });

  it.each([
    ['vendedor@marquez.test'],
    ['repartidor@marquez.test'],
    ['kiosco.don.pepe@example.com'],
  ])('%s no puede gestionar usuarios (403) en ninguna operación', async (email) => {
    const s = await iniciarSesion(e.app, email);
    expect((await api.listar(s)).status).toBe(403);
    expect((await api.crear(s, { nombre: 'X Y', email: emailNuevo(), rol: 'admin' })).status).toBe(403);
    expect((await api.editar(s, admin.usuarioId, { activo: false })).status).toBe(403);
    expect((await request(e.app).post(`/api/usuarios/${admin.usuarioId}/restablecer-password`).set(conToken(s.token))).status).toBe(403);
  });

  it('el administrador sí puede', async () => {
    expect((await api.listar(admin)).status).toBe(200);
  });
});

describe('listado', () => {
  it('pagina, ordena por nombre y no expone hashes', async () => {
    const res = await api.listar(admin, '?limite=5&pagina=2');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ pagina: 2, limite: 5 });
    expect(res.body.datos).toHaveLength(5);
    expect(res.body.total).toBeGreaterThan(30);
    expect(JSON.stringify(res.body)).not.toMatch(/hash/i);
    const nombres: string[] = res.body.datos.map((u: { nombre: string }) => u.nombre);
    expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, 'es')));
  });

  it('filtra por rol, estado, comercio y texto', async () => {
    const admins = await api.listar(admin, '?rol=admin');
    expect(admins.body.datos.every((u: { rol: string }) => u.rol === 'admin')).toBe(true);

    const comercio = await comercioId('Kiosco Don Pepe');
    const delComercio = await api.listar(admin, `?comercioId=${comercio}`);
    expect(delComercio.body.total).toBe(2);

    const buscar = await api.listar(admin, '?buscar=don.pepe');
    expect(buscar.body.datos.map((u: { email: string }) => u.email)).toContain('kiosco.don.pepe@example.com');

    expect((await api.listar(admin, '?activo=false')).body.datos.every((u: { activo: boolean }) => !u.activo)).toBe(true);
  });

  it('toma literales los comodines de la búsqueda y valida los parámetros', async () => {
    expect((await api.listar(admin, '?buscar=%25')).body.total).toBe(0);
    expect((await api.listar(admin, '?limite=1000')).status).toBe(400);
    expect((await api.listar(admin, '?rol=superusuario')).status).toBe(400);
  });
});

describe('alta de usuarios', () => {
  it('crea un usuario de comercio con contraseña temporal que debe cambiar al entrar', async () => {
    const email = emailNuevo();
    const res = await api.crear(admin, { nombre: 'Laura Gómez', email: email.toUpperCase(), rol: 'comercio', comercioId: await comercioId('Kiosco La Esquina') });
    expect(res.status).toBe(201);
    expect(res.body.usuario).toMatchObject({ email, rol: 'comercio', comercioNombre: 'Kiosco La Esquina', debeCambiarPassword: true, activo: true });
    expect(res.body.passwordTemporal).toMatch(/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{12}$/);

    const sesion = await iniciarSesion(e.app, email, res.body.passwordTemporal);
    const me = await request(e.app).get('/api/auth/me').set(conToken(sesion.token));
    expect(me.body).toMatchObject({ rol: 'comercio', debeCambiarPassword: true, comercio: { nombre: 'Kiosco La Esquina' } });
    expect((await request(e.app).get('/api/usuarios').set(conToken(sesion.token))).status).toBe(403);
  });

  it('si se indica una contraseña, no se devuelve ninguna temporal y se valida la política', async () => {
    const ok = await api.crear(admin, { nombre: 'Pablo Ruiz', email: emailNuevo(), rol: 'vendedor', password: 'ClaveInicial123' });
    expect(ok.status).toBe(201);
    expect(ok.body).not.toHaveProperty('passwordTemporal');
    expect((await api.crear(admin, { nombre: 'Pablo Ruiz', email: emailNuevo(), rol: 'vendedor', password: 'corta' })).status).toBe(400);
  });

  it('exige comercio para el rol comercio y lo prohíbe para los demás', async () => {
    expect((await api.crear(admin, { nombre: 'Sin Comercio', email: emailNuevo(), rol: 'comercio' })).status).toBe(400);
    expect((await api.crear(admin, { nombre: 'Con Comercio', email: emailNuevo(), rol: 'vendedor', comercioId: await comercioId('Kiosco Don Pepe') })).status).toBe(400);
    expect((await api.crear(admin, { nombre: 'Comercio Falso', email: emailNuevo(), rol: 'comercio', comercioId: 999999 })).status).toBe(400);
  });

  it('rechaza emails repetidos (sin distinguir mayúsculas) y datos inválidos', async () => {
    const dup = await api.crear(admin, { nombre: 'Repetido Uno', email: 'ADMIN@marquez.test', rol: 'vendedor' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.codigo).toBe('EMAIL_EN_USO');
    expect((await api.crear(admin, { nombre: 'X', email: 'no-es-email', rol: 'dueño' })).status).toBe(400);
  });

  it('deja constancia en la auditoría sin guardar contraseñas', async () => {
    const email = emailNuevo();
    const res = await api.crear(admin, { nombre: 'Auditado Uno', email, rol: 'repartidor' });
    const { rows } = await e.pool.query("SELECT usuario_id, datos FROM auditoria WHERE accion = 'usuario.crear' AND entidad_id = $1", [res.body.usuario.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].usuario_id).toBe(admin.usuarioId);
    expect(JSON.stringify(rows[0].datos)).not.toContain(res.body.passwordTemporal);
  });
});

describe('edición, baja y restablecimiento', () => {
  it('edita nombre y rol; el cambio de rol cierra las sesiones abiertas del usuario', async () => {
    const email = emailNuevo();
    const id = await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const sesion = await iniciarSesion(e.app, email);

    const res = await api.editar(admin, id, { nombre: 'Nombre Nuevo', rol: 'repartidor' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Nombre Nuevo', rol: 'repartidor' });
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie)).status).toBe(401);
  });

  it('dar de baja impide iniciar sesión y renovar, y se puede reactivar', async () => {
    const email = emailNuevo();
    const id = await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const sesion = await iniciarSesion(e.app, email);

    expect((await api.editar(admin, id, { activo: false })).body.activo).toBe(false);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(401);
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion = 'usuario.desactivar' AND entidad_id = $1", [id]);
    expect(rows).toHaveLength(1);

    await api.editar(admin, id, { activo: true });
    expect((await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(200);
  });

  it('pasar un usuario a "comercio" exige comercio, y sacarlo de comercio lo desvincula', async () => {
    const id = await insertarUsuario(e.pool, { email: emailNuevo(), rol: 'vendedor' });
    expect((await api.editar(admin, id, { rol: 'comercio' })).status).toBe(400);
    const comercio = await comercioId('Kiosco Tito');
    const aComercio = await api.editar(admin, id, { rol: 'comercio', comercioId: comercio });
    expect(aComercio.body).toMatchObject({ rol: 'comercio', comercioId: comercio });
    const aVendedor = await api.editar(admin, id, { rol: 'vendedor' });
    expect(aVendedor.body).toMatchObject({ rol: 'vendedor', comercioId: null });
  });

  it('un administrador no puede quitarse a sí mismo el acceso', async () => {
    const otro = emailNuevo();
    await insertarUsuario(e.pool, { email: otro, rol: 'admin' });
    const yo = await iniciarSesion(e.app, otro);
    for (const cambio of [{ activo: false }, { rol: 'vendedor' }]) {
      const res = await api.editar(yo, yo.usuarioId, cambio);
      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('OPERACION_NO_PERMITIDA');
    }
    // Sí puede editar su nombre.
    expect((await api.editar(yo, yo.usuarioId, { nombre: 'Mi Nombre Nuevo' })).status).toBe(200);
  });

  it('rechaza cambios vacíos o con campos desconocidos', async () => {
    const id = await insertarUsuario(e.pool, { email: emailNuevo(), rol: 'vendedor' });
    expect((await api.editar(admin, id, {})).status).toBe(400);
    expect((await api.editar(admin, id, { password_hash: 'x' })).status).toBe(400);
    expect((await api.editar(admin, 999999, { nombre: 'Nadie Aquí' })).status).toBe(404);
  });

  it('restablecer contraseña genera una temporal nueva, anula la vieja y cierra las sesiones', async () => {
    const email = emailNuevo();
    const id = await insertarUsuario(e.pool, { email, rol: 'vendedor' });
    const sesion = await iniciarSesion(e.app, email);

    const res = await request(e.app).post(`/api/usuarios/${id}/restablecer-password`).set(conToken(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.passwordTemporal).toEqual(expect.any(String));
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie)).status).toBe(401);
    expect((await request(e.app).post('/api/auth/login').send({ email, password: PASSWORD_DE_PRUEBA })).status).toBe(401);
    const nueva = await iniciarSesion(e.app, email, res.body.passwordTemporal);
    expect((await request(e.app).get('/api/auth/me').set(conToken(nueva.token))).body.debeCambiarPassword).toBe(true);
  });
});

describe('aislamiento entre distribuidoras', () => {
  it('un administrador no ve ni modifica usuarios de otra distribuidora', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra Distribuidora') RETURNING id");
    const otraId = Number(rows[0].id);
    const emailAdminB = emailNuevo();
    const emailUsuarioB = emailNuevo();
    await insertarUsuario(e.pool, { email: emailAdminB, rol: 'admin', distribuidoraId: otraId });
    const usuarioB = await insertarUsuario(e.pool, { email: emailUsuarioB, rol: 'vendedor', distribuidoraId: otraId });
    const adminB = await iniciarSesion(e.app, emailAdminB);

    // Cada uno ve solo lo suyo.
    const vistaB = await api.listar(adminB);
    expect(vistaB.body.datos.map((u: { email: string }) => u.email).sort()).toEqual([emailAdminB, emailUsuarioB].sort());
    expect((await api.listar(admin, '?limite=100')).body.datos.map((u: { email: string }) => u.email)).not.toContain(emailUsuarioB);

    // El admin A no puede ver, editar ni resetear a un usuario de B: para él no existe.
    expect((await request(e.app).get(`/api/usuarios/${usuarioB}`).set(conToken(admin.token))).status).toBe(404);
    expect((await api.editar(admin, usuarioB, { activo: false })).status).toBe(404);
    expect((await request(e.app).post(`/api/usuarios/${usuarioB}/restablecer-password`).set(conToken(admin.token))).status).toBe(404);

    // Tampoco puede crear un usuario de comercio apuntando a un comercio de B.
    const comercioB = Number((await e.pool.query("INSERT INTO comercios (distribuidora_id, nombre) VALUES ($1, 'Comercio B') RETURNING id", [otraId])).rows[0].id);
    expect((await api.crear(admin, { nombre: 'Intruso Uno', email: emailNuevo(), rol: 'comercio', comercioId: comercioB })).status).toBe(400);
    // Y el usuario B sigue intacto.
    const { rows: intacto } = await e.pool.query('SELECT activo FROM usuarios WHERE id = $1', [usuarioB]);
    expect(intacto[0].activo).toBe(true);
  });
});
