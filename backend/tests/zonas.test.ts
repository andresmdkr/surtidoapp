import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diaIso, hoyArgentina } from '../src/dominio/fechas.js';
import { proximaFechaDeEntrega } from '../src/dominio/entregas.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  put: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).put(ruta).set(conToken(s.token)).send(cuerpo),
  del: (s: SesionDePrueba, ruta: string) => request(e.app).delete(ruta).set(conToken(s.token)),
};
const nuevaZona = (extra: Record<string, unknown> = {}) => api.post(admin, '/api/zonas', { nombre: `Zona de prueba ${++n}`, diasEntrega: [2, 4], ...extra });

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('próxima fecha de entrega (dominio)', () => {
  // 2026-10-05 es lunes.
  it('es el primer día de reparto posterior a la fecha de partida', () => {
    expect(diaIso('2026-10-05')).toBe(1);
    expect(proximaFechaDeEntrega([1, 3, 5], '2026-10-05')).toBe('2026-10-07'); // lunes → miércoles
    expect(proximaFechaDeEntrega([1, 3, 5], '2026-10-07')).toBe('2026-10-09'); // miércoles → viernes
    expect(proximaFechaDeEntrega([1, 3, 5], '2026-10-09')).toBe('2026-10-12'); // viernes → lunes siguiente
    expect(proximaFechaDeEntrega([1, 3, 5], '2026-10-10')).toBe('2026-10-12'); // sábado → lunes
  });

  it('un pedido de hoy nunca se entrega hoy, aunque hoy sea día de reparto', () => {
    expect(proximaFechaDeEntrega([1], '2026-10-05')).toBe('2026-10-12');
  });

  it('con un solo día a la semana, cae siempre dentro de los próximos 7 días', () => {
    for (let dia = 5; dia <= 11; dia++) {
      const desde = `2026-10-${String(dia).padStart(2, '0')}`;
      const entrega = proximaFechaDeEntrega([4], desde)!;
      expect(diaIso(entrega)).toBe(4);
      expect(entrega > desde).toBe(true);
    }
  });

  it('cruza el fin de mes y de año', () => {
    expect(proximaFechaDeEntrega([1], '2026-12-31')).toBe('2027-01-04');
    expect(proximaFechaDeEntrega([7], '2026-10-30')).toBe('2026-11-01');
  });

  it('una zona sin días de entrega no tiene próxima fecha', () => {
    expect(proximaFechaDeEntrega([], '2026-10-05')).toBeNull();
  });
});

describe('permisos', () => {
  it('administrador, vendedor y repartidor ven las zonas; solo el administrador las modifica; el comercio no accede', async () => {
    expect((await request(e.app).get('/api/zonas')).status).toBe(401);
    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    const repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    for (const s of [admin, vendedor, repartidor]) expect((await api.get(s, '/api/zonas')).status).toBe(200);
    expect((await api.get(comercio, '/api/zonas')).status).toBe(403);
    for (const s of [vendedor, repartidor, comercio]) {
      expect((await api.post(s, '/api/zonas', { nombre: 'Intrusa', diasEntrega: [1] })).status).toBe(403);
      expect((await api.put(s, '/api/zonas/1', { nombre: 'Intrusa', diasEntrega: [1] })).status).toBe(403);
      expect((await api.del(s, '/api/zonas/1')).status).toBe(403);
    }
  });
});

describe('zonas de reparto', () => {
  it('lista las zonas con sus días, la cantidad de comercios activos y la próxima entrega', async () => {
    const res = await api.get(admin, '/api/zonas');
    expect(res.status).toBe(200);
    expect(res.body.map((z: { nombre: string }) => z.nombre)).toEqual(['Capital · Centro', 'Chimbas y Santa Lucía', 'Rawson', 'Rivadavia']);
    const rivadavia = res.body.find((z: { nombre: string }) => z.nombre === 'Rivadavia');
    expect(rivadavia.diasEntrega).toEqual([2, 4]);
    expect(rivadavia.cantidadComercios).toBeGreaterThan(5);

    const hoy = hoyArgentina(new Date());
    expect(rivadavia.proximaEntrega).toBe(proximaFechaDeEntrega([2, 4], hoy));
    expect(rivadavia.proximaEntrega > hoy).toBe(true);
    expect([2, 4]).toContain(diaIso(rivadavia.proximaEntrega));
  });

  it('crea una zona ordenando y sin repetir los días', async () => {
    const res = await nuevaZona({ diasEntrega: [5, 1, 3, 1, 5] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ diasEntrega: [1, 3, 5], cantidadComercios: 0 });
    expect(res.body.proximaEntrega).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('valida el nombre y los días', async () => {
    expect((await nuevaZona({ nombre: 'x' })).status).toBe(400);
    expect((await nuevaZona({ diasEntrega: [] })).status).toBe(400);
    expect((await nuevaZona({ diasEntrega: [0] })).status).toBe(400);
    expect((await nuevaZona({ diasEntrega: [8] })).status).toBe(400);
    expect((await nuevaZona({ diasEntrega: [1.5] })).status).toBe(400);
    expect((await nuevaZona({ diasEntrega: 'lunes' })).status).toBe(400);
  });

  it('no permite nombres repetidos', async () => {
    const dup = await nuevaZona({ nombre: 'Rawson' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.codigo).toBe('NOMBRE_EN_USO');
  });

  it('edita el nombre y los días, y deja el rastro en la auditoría', async () => {
    const zona = (await nuevaZona()).body;
    const res = await api.put(admin, `/api/zonas/${zona.id}`, { nombre: 'Zona renombrada', diasEntrega: [6] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Zona renombrada', diasEntrega: [6] });
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion IN ('zona.crear','zona.editar') AND entidad_id = $1", [zona.id]);
    expect(rows).toHaveLength(2);
    expect((await api.put(admin, '/api/zonas/999999', { nombre: 'Nadie', diasEntrega: [1] })).status).toBe(404);
  });

  it('no deja eliminar una zona con comercios, y elimina una vacía', async () => {
    const conComercios = (await api.get(admin, '/api/zonas')).body.find((z: { nombre: string }) => z.nombre === 'Rawson');
    const res = await api.del(admin, `/api/zonas/${conComercios.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('ZONA_CON_COMERCIOS');

    const vacia = (await nuevaZona()).body;
    expect((await api.del(admin, `/api/zonas/${vacia.id}`)).status).toBe(204);
    expect((await api.del(admin, `/api/zonas/${vacia.id}`)).status).toBe(404);
  });

  it('cada distribuidora ve y modifica solo sus zonas', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Distribuidora Z') RETURNING id");
    await insertarUsuario(e.pool, { email: 'admin.z@zonas.test', rol: 'admin', distribuidoraId: Number(rows[0].id) });
    const adminZ = await iniciarSesion(e.app, 'admin.z@zonas.test');
    const zonaZ = (await api.post(adminZ, '/api/zonas', { nombre: 'Rawson', diasEntrega: [1] })); // mismo nombre que otra distribuidora: permitido
    expect(zonaZ.status).toBe(201);

    expect((await api.get(adminZ, '/api/zonas')).body).toHaveLength(1);
    const ajena = (await api.get(admin, '/api/zonas')).body.find((z: { nombre: string }) => z.nombre === 'Rawson');
    expect((await api.put(adminZ, `/api/zonas/${ajena.id}`, { nombre: 'Robada', diasEntrega: [1] })).status).toBe(404);
    expect((await api.del(adminZ, `/api/zonas/${ajena.id}`)).status).toBe(404);
    expect((await api.put(admin, `/api/zonas/${zonaZ.body.id}`, { nombre: 'Robada', diasEntrega: [1] })).status).toBe(404);
  });
});
