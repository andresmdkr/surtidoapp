import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asegurarPlataforma } from '../src/db/plataforma.js';
import { hoyArgentina } from '../src/dominio/fechas.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, PASSWORD_DE_PRUEBA, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let dueno: SesionDePrueba;
let admin: SesionDePrueba;
let planId: number;
let delSur: { id: number; adminEmail: string; passwordTemporal: string };

const get = (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token));
const post = (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo);
const put = (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).put(ruta).set(conToken(s.token)).send(cuerpo);

const NUEVA = {
  nombre: 'Distribuidora Del Sur',
  razonSocial: 'Del Sur Distribuciones S.R.L.',
  cuit: '30-71500000-4',
  condicionIva: 'responsable_inscripto',
  domicilio: 'Av. San Martín 850, Mendoza',
  puntoVenta: 1,
  admin: { nombre: 'Carolina Benítez', email: 'carolina@delsur.example.com' },
  diaVencimiento: 10,
};

beforeAll(async () => {
  e = await crearEntorno();
  const plataforma = await asegurarPlataforma(e.pool, { nombre: 'Dueño de SurtidoAPP', email: 'dueno@surtidoapp.test', password: PASSWORD_DE_PRUEBA });
  expect(plataforma.duenoCreado).not.toBeNull();
  await e.pool.query("UPDATE usuarios SET debe_cambiar_password = FALSE WHERE rol = 'dueno'");
  dueno = await iniciarSesion(e.app, 'dueno@surtidoapp.test');
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('el dueño de la plataforma', () => {
  it('el arranque es idempotente: no crea un segundo dueño ni una segunda plataforma', async () => {
    const otra = await asegurarPlataforma(e.pool, { nombre: 'Otro', email: 'otro@surtidoapp.test' });
    expect(otra.duenoCreado).toBeNull();
    const { rows } = await e.pool.query("SELECT (SELECT COUNT(*) FROM distribuidoras WHERE es_plataforma) AS plataformas, (SELECT COUNT(*) FROM usuarios WHERE rol = 'dueno') AS duenos");
    expect(rows[0]).toEqual({ plataformas: '1', duenos: '1' });
  });

  it('solo el dueño usa el panel: el administrador de una distribuidora recibe 403', async () => {
    expect((await get(dueno, '/api/plataforma/resumen')).status).toBe(200);
    for (const ruta of ['/api/plataforma/resumen', '/api/plataforma/distribuidoras', '/api/plataforma/cobros', '/api/plataforma/planes']) {
      expect((await get(admin, ruta)).status, ruta).toBe(403);
    }
    expect((await request(e.app).get('/api/plataforma/resumen')).status).toBe(401);
  });

  it('el dueño no ve ni toca datos de negocio de las distribuidoras', async () => {
    for (const ruta of ['/api/comercios', '/api/productos', '/api/pedidos', '/api/cobranzas/deudores', '/api/reportes/resumen']) {
      expect((await get(dueno, ruta)).status, ruta).toBe(403);
    }
  });

  it('una distribuidora cliente no puede crear ni asignar el rol dueño (ni por la API ni por la base)', async () => {
    const creado = await post(admin, '/api/usuarios', { nombre: 'Intruso', email: 'intruso@marquez.test', rol: 'dueno', password: PASSWORD_DE_PRUEBA });
    expect(creado.status).toBe(400);
    const otro = await insertarUsuario(e.pool, { email: 'vendedor.nuevo@marquez.test', rol: 'vendedor' });
    await expect(e.pool.query("UPDATE usuarios SET rol = 'dueno' WHERE id = $1", [otro])).rejects.toMatchObject({ code: '23514' });
    // Y la plataforma tampoco admite usuarios de otro rol.
    const { rows } = await e.pool.query('SELECT id FROM distribuidoras WHERE es_plataforma');
    await expect(insertarUsuario(e.pool, { email: 'admin@plataforma.test', rol: 'admin', distribuidoraId: rows[0].id })).rejects.toMatchObject({ code: '23514' });
  });
});

describe('planes y alta de una distribuidora', () => {
  it('crea y edita planes, con nombre único', async () => {
    const plan = await post(dueno, '/api/plataforma/planes', { nombre: 'Estándar', descripcion: 'Hasta 50 comercios', precioMensual: '45000' });
    expect(plan.status).toBe(201);
    expect(plan.body).toMatchObject({ nombre: 'Estándar', precioMensual: '45000.00', activo: true, distribuidoras: 0 });
    planId = plan.body.id;
    expect((await post(dueno, '/api/plataforma/planes', { nombre: 'Estándar', precioMensual: '1' })).status).toBe(409);
    const editado = await put(dueno, `/api/plataforma/planes/${planId}`, { nombre: 'Estándar', descripcion: 'Hasta 80 comercios', precioMensual: '48000', activo: true });
    expect(editado.body).toMatchObject({ descripcion: 'Hasta 80 comercios', precioMensual: '48000.00' });
  });

  it('da de alta una distribuidora con su administrador, su plan y su primera cuota', async () => {
    const res = await post(dueno, '/api/plataforma/distribuidoras', { ...NUEVA, planId });
    expect(res.status).toBe(201);
    expect(res.body.distribuidora).toMatchObject({ nombre: 'Distribuidora Del Sur', estado: 'activa', precioMensual: '48000.00', plan: { id: planId, nombre: 'Estándar' }, adminEmail: 'carolina@delsur.example.com', diaVencimiento: 10 });
    expect(res.body.admin.passwordTemporal).toMatch(/^[A-Za-z0-9]{12}$/);
    delSur = { id: res.body.distribuidora.id, adminEmail: res.body.admin.email, passwordTemporal: res.body.admin.passwordTemporal };

    // La cuota del mes vence el día 10: para que la prueba no dependa del día en que se corre, se la deja venciendo en 5 días.
    await e.pool.query("UPDATE cobros_plataforma SET fecha_vencimiento = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 5 WHERE distribuidora_id = $1", [delSur.id]);
    const cobros = await get(dueno, `/api/plataforma/cobros?distribuidoraId=${delSur.id}`);
    expect(cobros.body.datos).toHaveLength(1);
    expect(cobros.body.datos[0]).toMatchObject({ importe: '48000.00', estado: 'pendiente', periodo: hoyArgentina(new Date()).slice(0, 7) });
  });

  it('rechaza datos inválidos: email repetido, CUIT mal, plan inexistente', async () => {
    expect((await post(dueno, '/api/plataforma/distribuidoras', { ...NUEVA, nombre: 'Otra', admin: { nombre: 'Ana', email: 'carolina@delsur.example.com' } })).status).toBe(400);
    expect((await post(dueno, '/api/plataforma/distribuidoras', { ...NUEVA, nombre: 'Otra', cuit: '20-11111111-1', admin: { nombre: 'Ana', email: 'ana@otra.example.com' } })).status).toBe(400);
    expect((await post(dueno, '/api/plataforma/distribuidoras', { ...NUEVA, nombre: 'Otra', planId: 9999, admin: { nombre: 'Ana', email: 'ana@otra.example.com' } })).status).toBe(400);
  });

  it('el administrador nuevo entra con la contraseña temporal y la cambia; su suscripción queda visible', async () => {
    const login = await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: delSur.passwordTemporal });
    expect(login.status).toBe(200);
    expect(login.body.usuario.debeCambiarPassword).toBe(true);
    const cambio = await request(e.app).post('/api/auth/cambiar-password').set(conToken(login.body.accessToken)).set('Cookie', login.headers['set-cookie'] as unknown as string[]).send({ passwordActual: delSur.passwordTemporal, passwordNueva: PASSWORD_DE_PRUEBA });
    expect(cambio.status).toBe(200);
    const sesion = await iniciarSesion(e.app, delSur.adminEmail);
    const suscripcion = await get(sesion, '/api/suscripcion');
    expect(suscripcion.status).toBe(200);
    expect(suscripcion.body).toMatchObject({ estado: 'activa', precioMensual: '48000.00', plan: { nombre: 'Estándar' }, pendiente: '48000.00' });
    expect(suscripcion.body.vencido).toMatchObject({ importe: '0.00', cuotas: 0 });
  });

  it('la lista de distribuidoras no incluye la plataforma', async () => {
    const lista = await get(dueno, '/api/plataforma/distribuidoras');
    expect(lista.body.map((d: { nombre: string }) => d.nombre)).toEqual(['Distribuidora Del Sur', 'Distribuidora Marquez']);
  });
});

describe('cobro mensual y cumplimiento', () => {
  it('generar las cuotas es idempotente y respeta el servicio activo', async () => {
    const { ServicioPlataforma } = await import('../src/modulos/plataforma/plataforma.servicio.js');
    const { ControlDeServicio } = await import('../src/seguridad/servicio-activo.js');
    const servicio = new ServicioPlataforma(e.pool, new ControlDeServicio(e.pool), { configurar() {}, adjuntar() {}, emitirAUsuario() {}, desconectarDistribuidora() {}, async cerrar() {} }, e.notificaciones);
    const hoy = hoyArgentina(new Date());
    expect(await servicio.generarCobros(hoy)).toBe(0); // la de este mes ya se emitió al dar de alta
    // Un mes más adelante emite una cuota nueva; repetirlo no duplica.
    const [anio, mes] = hoy.split('-').map(Number) as [number, number];
    const proximo = `${mes === 12 ? anio + 1 : anio}-${String(mes === 12 ? 1 : mes + 1).padStart(2, '0')}-01`;
    expect(await servicio.generarCobros(proximo)).toBe(1);
    expect(await servicio.generarCobros(proximo)).toBe(0);
    const { rows } = await e.pool.query('SELECT periodo FROM cobros_plataforma WHERE distribuidora_id = $1 ORDER BY periodo', [delSur.id]);
    expect(rows).toHaveLength(2);
    // Borra la cuota futura para no alterar el resto de las pruebas.
    await e.pool.query('DELETE FROM cobros_plataforma WHERE distribuidora_id = $1 AND periodo = $2', [delSur.id, proximo.slice(0, 7)]);
  });

  it('registra un pago a término y deja la distribuidora al día', async () => {
    const [cobro] = (await get(dueno, `/api/plataforma/cobros?distribuidoraId=${delSur.id}`)).body.datos;
    const pago = await post(dueno, `/api/plataforma/cobros/${cobro.id}/pagar`, { medio: 'transferencia', referencia: 'CBU 0001' });
    expect(pago.status).toBe(200);
    expect(pago.body).toMatchObject({ estado: 'pagado', medioPago: 'transferencia', referencia: 'CBU 0001' });
    expect((await post(dueno, `/api/plataforma/cobros/${cobro.id}/pagar`, { medio: 'efectivo' })).status).toBe(409);
    expect((await post(dueno, `/api/plataforma/cobros/${cobro.id}/anular`, { motivo: 'error' })).status).toBe(409);
    const detalle = (await get(dueno, `/api/plataforma/distribuidoras/${delSur.id}`)).body;
    expect(detalle.cumplimiento).toMatchObject({ cuotas: 1, pagadasATermino: 1, porcentaje: 100, impagas: 0 });
  });

  it('una cuota vencida cuenta como mora, baja el cumplimiento y aparece en el resumen', async () => {
    // Cuota de hace 2 meses, vencida hace ~50 días, sin pagar.
    const hoy = new Date();
    const vence = new Date(hoy.getTime() - 50 * 86_400_000).toISOString().slice(0, 10);
    await e.pool.query("INSERT INTO cobros_plataforma (distribuidora_id, periodo, concepto, importe, emitido_en, fecha_vencimiento) VALUES ($1, '2020-01', 'Servicio atrasado', 48000, $2, $2)", [delSur.id, vence]);
    const detalle = (await get(dueno, `/api/plataforma/distribuidoras/${delSur.id}`)).body;
    expect(detalle.cumplimiento).toMatchObject({ cuotas: 2, pagadasATermino: 1, impagas: 1, porcentaje: 50, importeVencido: '48000.00' });
    expect(detalle.cumplimiento.diasDeAtrasoMaximo).toBeGreaterThanOrEqual(49);
    const resumen = (await get(dueno, '/api/plataforma/resumen')).body;
    expect(resumen.vencido).toMatchObject({ importe: '48000.00', distribuidoras: 1 });
    expect(resumen.enMora[0]).toMatchObject({ nombre: 'Distribuidora Del Sur', importe: '48000.00' });
    expect(resumen.distribuidoras).toMatchObject({ activas: 2, suspendidas: 0, baja: 0 });
    const vencidos = await get(dueno, '/api/plataforma/cobros?estado=vencido');
    expect(vencidos.body.datos).toHaveLength(1);
    expect(vencidos.body.datos[0]).toMatchObject({ estado: 'vencido', concepto: 'Servicio atrasado' });
    // La propia distribuidora ve su mora.
    const sesion = await iniciarSesion(e.app, delSur.adminEmail);
    expect((await get(sesion, '/api/suscripcion')).body.vencido).toMatchObject({ importe: '48000.00', cuotas: 1 });
  });

  it('anular una cuota exige motivo y la saca de la deuda', async () => {
    const [vencida] = (await get(dueno, '/api/plataforma/cobros?estado=vencido')).body.datos;
    expect((await post(dueno, `/api/plataforma/cobros/${vencida.id}/anular`, { motivo: '' })).status).toBe(400);
    const anulada = await post(dueno, `/api/plataforma/cobros/${vencida.id}/anular`, { motivo: 'Bonificación acordada' });
    expect(anulada.body).toMatchObject({ estado: 'anulado', anuladoMotivo: 'Bonificación acordada' });
    expect((await get(dueno, `/api/plataforma/distribuidoras/${delSur.id}`)).body.cumplimiento).toMatchObject({ cuotas: 1, impagas: 0, porcentaje: 100 });
  });

  it('un pago fuera de término baja el porcentaje de cumplimiento', async () => {
    await e.pool.query("INSERT INTO cobros_plataforma (distribuidora_id, periodo, concepto, importe, emitido_en, fecha_vencimiento, estado, pagado_en, medio_pago) VALUES ($1, '2020-02', 'Servicio con demora', 48000, '2020-02-01', '2020-02-10', 'pagado', '2020-02-15', 'efectivo')", [delSur.id]);
    expect((await get(dueno, `/api/plataforma/distribuidoras/${delSur.id}`)).body.cumplimiento).toMatchObject({ cuotas: 2, pagadasATermino: 1, pagadasConDemora: 1, porcentaje: 50, demoraPromedioDias: 5 });
  });
});

describe('suspensión y baja: la distribuidora pierde el acceso', () => {
  let sesion: SesionDePrueba;

  it('suspender exige un motivo y corta el acceso de inmediato: token, renovación e ingreso', async () => {
    sesion = await iniciarSesion(e.app, delSur.adminEmail);
    expect((await get(sesion, '/api/comercios')).status).toBe(200);

    expect((await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'suspendida' })).status).toBe(400);
    e.desconexiones.length = 0;
    const res = await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'suspendida', motivo: 'Falta de pago de dos cuotas' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'suspendida', estadoMotivo: 'Falta de pago de dos cuotas' });
    expect(e.desconexiones).toEqual([delSur.id]);

    // El token que ya tenía deja de servir al instante.
    const conTokenViejo = await get(sesion, '/api/comercios');
    expect(conTokenViejo.status).toBe(403);
    expect(conTokenViejo.body.error.codigo).toBe('DISTRIBUIDORA_SIN_SERVICIO');
    // No puede renovar la sesión: se le explica el motivo (y la sesión queda cerrada).
    const renovar = await request(e.app).post('/api/auth/refresh').set('Cookie', sesion.cookie);
    expect(renovar.status).toBe(403);
    expect(renovar.body.error.codigo).toBe('DISTRIBUIDORA_SIN_SERVICIO');
    // Ni volver a entrar, aunque la contraseña sea correcta.
    const login = await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: PASSWORD_DE_PRUEBA });
    expect(login.status).toBe(403);
    expect(login.body.error.codigo).toBe('DISTRIBUIDORA_SIN_SERVICIO');
    // Con contraseña incorrecta sigue siendo un error de credenciales (no revela nada).
    expect((await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: 'incorrecta1' })).status).toBe(401);
    // Los usuarios de las otras distribuidoras no se ven afectados.
    expect((await get(admin, '/api/comercios')).status).toBe(200);
  });

  it('al reactivarla, vuelve a funcionar con las mismas credenciales', async () => {
    expect((await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'activa' })).body).toMatchObject({ estado: 'activa', estadoMotivo: null });
    const nueva = await iniciarSesion(e.app, delSur.adminEmail);
    expect((await get(nueva, '/api/comercios')).status).toBe(200);
  });

  it('la baja también bloquea, deja constancia en la auditoría y no borra los datos', async () => {
    const nueva = await iniciarSesion(e.app, delSur.adminEmail);
    expect((await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'baja', motivo: 'Cerró el contrato' })).body.estado).toBe('baja');
    expect((await get(nueva, '/api/comercios')).status).toBe(403);
    expect((await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: PASSWORD_DE_PRUEBA })).status).toBe(403);
    const { rows } = await e.pool.query("SELECT COUNT(*) AS n FROM usuarios WHERE distribuidora_id = $1", [delSur.id]);
    expect(Number(rows[0].n)).toBe(1);
    const auditoria = await e.pool.query("SELECT accion FROM auditoria WHERE accion LIKE 'plataforma.distribuidora_%' ORDER BY id");
    expect(auditoria.rows.map((r) => r.accion)).toEqual(['plataforma.distribuidora_crear', 'plataforma.distribuidora_suspender', 'plataforma.distribuidora_reactivar', 'plataforma.distribuidora_baja']);
    expect((await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'baja', motivo: 'otra vez' })).status).toBe(409);
  });

  it('una distribuidora dada de baja se puede volver a activar', async () => {
    const { rows } = await e.pool.query("SELECT estado FROM distribuidoras WHERE id = $1", [delSur.id]);
    expect(rows[0].estado).toBe('baja');
    await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/estado`, { estado: 'activa' });
    expect((await iniciarSesion(e.app, delSur.adminEmail)).token).toBeTruthy();
  });

  it('el dueño no puede suspender la plataforma ni a una distribuidora que no existe', async () => {
    const { rows } = await e.pool.query('SELECT id FROM distribuidoras WHERE es_plataforma');
    expect((await post(dueno, `/api/plataforma/distribuidoras/${rows[0].id}/estado`, { estado: 'suspendida', motivo: 'x' })).status).toBe(404);
    expect((await post(dueno, '/api/plataforma/distribuidoras/99999/estado', { estado: 'suspendida', motivo: 'x' })).status).toBe(404);
  });

  it('si la suspensión no pasó por el panel, renovar la sesión igual falla (403) y la cierra', async () => {
    const abierta = await iniciarSesion(e.app, delSur.adminEmail, PASSWORD_DE_PRUEBA).catch(async () => {
      await e.pool.query('UPDATE usuarios SET password_hash = (SELECT password_hash FROM usuarios WHERE email = $1) WHERE email = $2', ['admin@marquez.test', delSur.adminEmail]);
      return iniciarSesion(e.app, delSur.adminEmail);
    });
    await e.pool.query("UPDATE distribuidoras SET estado = 'suspendida', estado_motivo = 'directo' WHERE id = $1", [delSur.id]);
    const renovar = await request(e.app).post('/api/auth/refresh').set('Cookie', abierta.cookie);
    expect(renovar.status).toBe(403);
    expect(renovar.body.error.codigo).toBe('DISTRIBUIDORA_SIN_SERVICIO');
    await e.pool.query("UPDATE distribuidoras SET estado = 'activa', estado_motivo = NULL WHERE id = $1", [delSur.id]);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', abierta.cookie)).status).toBe(401); // la sesión quedó cerrada
  });

  it('restablece la contraseña del administrador con una temporal nueva y cierra sus sesiones', async () => {
    const sesionAnterior = await iniciarSesion(e.app, delSur.adminEmail);
    const res = await post(dueno, `/api/plataforma/distribuidoras/${delSur.id}/restablecer-admin`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(delSur.adminEmail);
    expect((await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: PASSWORD_DE_PRUEBA })).status).toBe(401);
    const login = await request(e.app).post('/api/auth/login').send({ email: delSur.adminEmail, password: res.body.passwordTemporal });
    expect(login.status).toBe(200);
    expect(login.body.usuario.debeCambiarPassword).toBe(true);
    expect((await request(e.app).post('/api/auth/refresh').set('Cookie', sesionAnterior.cookie)).status).toBe(401);
  });

});
