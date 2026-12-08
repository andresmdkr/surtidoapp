import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { puedeCancelar } from '../src/dominio/pedidos.js';
import { carteraDe, tienePermiso } from '../src/seguridad/permisos.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let pepe: SesionDePrueba; // usuario del Kiosco Don Pepe
let preventista: SesionDePrueba;
let otroPreventista: SesionDePrueba;
let idPreventista: number;
let idDonPepe: number;
let idEsquina: number;
let producto: { id: number; precio: string };

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object = {}) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};
const comercioId = async (nombre: string): Promise<number> => Number((await e.pool.query('SELECT id FROM comercios WHERE nombre = $1', [nombre])).rows[0].id);
const lineas = () => [{ productoId: producto.id, cantidad: 2, precioEsperado: producto.precio }];

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  pepe = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
  idPreventista = await insertarUsuario(e.pool, { email: 'preventista@prueba.test', rol: 'preventista', nombre: 'Pablo Medina' });
  await insertarUsuario(e.pool, { email: 'otro.preventista@prueba.test', rol: 'preventista', nombre: 'Romina Sosa' });
  preventista = await iniciarSesion(e.app, 'preventista@prueba.test');
  otroPreventista = await iniciarSesion(e.app, 'otro.preventista@prueba.test');
  idDonPepe = await comercioId('Kiosco Don Pepe');
  idEsquina = await comercioId('Kiosco La Esquina');
  const distribuidoraId = Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);
  const { rows } = await e.pool.query("INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, 'Producto del preventista', 1210, 21, 100) RETURNING id", [distribuidoraId]);
  producto = { id: rows[0].id, precio: '1210.00' };
});
afterAll(async () => {
  await e.cerrar();
});

describe('rol preventista (permisos)', () => {
  it('toma pedidos y ve comercios, pero no gestiona pedidos, ni cobra, ni ve cobranzas o reportes', () => {
    for (const p of ['comercios:ver', 'productos:ver', 'pedidos:crear', 'pedidos:ver_cartera'] as const) expect(tienePermiso('preventista', p), p).toBe(true);
    for (const p of ['pedidos:ver_todos', 'pedidos:gestionar', 'pedidos:confirmar', 'pagos:registrar', 'cuenta:ver_todas', 'reportes:ver', 'comercios:gestionar'] as const) {
      expect(tienePermiso('preventista', p), p).toBe(false);
    }
  });
  it('solo el preventista tiene cartera; puede cancelar lo que cargó mientras no esté confirmado', () => {
    expect(carteraDe({ rol: 'preventista', id: 7 })).toBe(7);
    expect(carteraDe({ rol: 'vendedor', id: 7 })).toBeNull();
    expect(puedeCancelar('preventista', 'pendiente')).toBe(true);
    expect(puedeCancelar('preventista', 'confirmado')).toBe(false);
  });
});

describe('cartera', () => {
  it('el administrador asigna un preventista al comercio; no acepta a alguien que no es preventista', async () => {
    const res = await api.patch(admin, `/api/comercios/${idDonPepe}`, { preventistaId: idPreventista });
    expect(res.status).toBe(200);
    expect(res.body.preventista).toEqual({ id: idPreventista, nombre: 'Pablo Medina' });

    const noEs = await api.patch(admin, `/api/comercios/${idEsquina}`, { preventistaId: admin.usuarioId });
    expect(noEs.status).toBe(400);

    const lista = await api.get(admin, '/api/comercios/preventistas');
    expect(lista.body).toEqual(expect.arrayContaining([{ id: idPreventista, nombre: 'Pablo Medina', comercios: 1 }]));
  });

  it('el preventista solo ve los comercios de su cartera (con su deuda); uno ajeno no existe para él', async () => {
    const lista = await api.get(preventista, '/api/comercios');
    expect(lista.status).toBe(200);
    expect(lista.body.datos.map((c: { id: number }) => c.id)).toEqual([idDonPepe]);
    expect(lista.body.datos[0].cuenta).toBeDefined();
    expect((await api.get(preventista, `/api/comercios/${idDonPepe}`)).status).toBe(200);
    expect((await api.get(preventista, `/api/comercios/${idEsquina}`)).status).toBe(404);
    expect((await api.get(otroPreventista, '/api/comercios')).body.datos).toEqual([]);
  });
});

describe('pedido a nombre del comercio', () => {
  let pedidoDelPreventista: number;
  let pedidoDelComercio: number;

  it('el preventista carga un pedido para un comercio de su cartera y queda registrado quién lo cargó', async () => {
    const res = await api.post(preventista, '/api/pedidos', { comercioId: idDonPepe, lineas: lineas(), claveIdempotencia: 'preventista-0001' });
    expect(res.status).toBe(201);
    expect(res.body.comercio.id).toBe(idDonPepe);
    expect(res.body.creadoPor).toBe('Pablo Medina');
    pedidoDelPreventista = res.body.id;
  });

  it('no puede cargar pedidos para un comercio fuera de su cartera', async () => {
    const res = await api.post(preventista, '/api/pedidos', { comercioId: idEsquina, lineas: lineas() });
    expect(res.status).toBe(404);
  });

  it('el pedido que hace el propio comercio también aparece en la cartera del preventista (y le llega el aviso)', async () => {
    const res = await api.post(pepe, '/api/pedidos', { lineas: lineas() });
    expect(res.status).toBe(201);
    pedidoDelComercio = res.body.id;

    const lista = await api.get(preventista, '/api/pedidos');
    const ids = lista.body.datos.map((p: { id: number }) => p.id);
    expect(ids).toEqual(expect.arrayContaining([pedidoDelPreventista, pedidoDelComercio]));

    const { rows } = await e.pool.query("SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = $1 AND tipo = 'pedido_nuevo'", [idPreventista]);
    expect(Number(rows[0].n)).toBeGreaterThanOrEqual(1);
  });

  it('otro preventista no ve esos pedidos', async () => {
    expect((await api.get(otroPreventista, '/api/pedidos')).body.datos).toEqual([]);
    expect((await api.get(otroPreventista, `/api/pedidos/${pedidoDelComercio}`)).status).toBe(404);
    expect((await api.post(otroPreventista, `/api/pedidos/${pedidoDelPreventista}/cancelar`)).status).toBe(404);
  });

  it('puede traer el último pedido de un comercio de su cartera para repetirlo (no el de uno ajeno)', async () => {
    const res = await api.get(preventista, `/api/pedidos/ultimo/repetir?comercioId=${idDonPepe}`);
    expect(res.status).toBe(200);
    expect(res.body.pedido.id).toBe(pedidoDelComercio);
    expect(res.body.lineas[0]).toMatchObject({ productoId: producto.id, cantidad: 2 });
    expect((await api.get(preventista, `/api/pedidos/ultimo/repetir?comercioId=${idEsquina}`)).status).toBe(404);
    expect((await api.get(preventista, '/api/pedidos/ultimo/repetir')).status).toBe(403);
  });

  it('en la lista de pedidos de su cartera se sabe quién cargó cada uno (él o el comercio)', async () => {
    const lista = (await api.get(preventista, '/api/pedidos?limite=50')).body.datos as { id: number; cargadoPor: { id: number; esComercio: boolean } | null }[];
    expect(lista.find((p) => p.id === pedidoDelPreventista)?.cargadoPor).toMatchObject({ id: idPreventista, esComercio: false });
    expect(lista.find((p) => p.id === pedidoDelComercio)?.cargadoPor).toMatchObject({ esComercio: true });
  });

  it('no accede a la bandeja de gestión ni confirma pedidos', async () => {
    expect((await api.get(preventista, '/api/pedidos/contadores')).status).toBe(403);
    expect((await api.post(preventista, `/api/pedidos/${pedidoDelPreventista}/confirmar`)).status).toBe(403);
  });

  it('su resumen trae la ruta de visitas: el comercio con pedido en curso aparece marcado', async () => {
    const res = await api.get(preventista, '/api/preventistas/mi-resumen');
    expect(res.status).toBe(200);
    expect(res.body.visitas.map((c: { id: number }) => c.id)).toEqual([idDonPepe]);
    expect(res.body.visitas[0]).toMatchObject({ pedidoEnCurso: true, pedidoEnCursoId: pedidoDelComercio, diasSinPedir: 0 });
    expect(res.body.comisionPorcentaje).toBeNull();
    expect(res.body.comisionEstimada).toBeNull();
    // Solo el preventista tiene cartera.
    expect((await api.get(admin, '/api/preventistas/mi-resumen')).status).toBe(403);
    expect((await api.get(pepe, '/api/preventistas/mi-resumen')).status).toBe(403);
  });

  it('puede cancelar un pedido de su cartera que todavía no se confirmó', async () => {
    const res = await api.post(preventista, `/api/pedidos/${pedidoDelPreventista}/cancelar`, { motivo: 'El comercio se arrepintió' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('cancelado');
  });
});

describe('comisión y ventas del preventista', () => {
  it('el administrador le carga la comisión; solo se guarda para un preventista', async () => {
    const res = await api.patch(admin, `/api/usuarios/${idPreventista}`, { comisionPorcentaje: 3 });
    expect(res.status).toBe(200);
    expect(res.body.comisionPorcentaje).toBe(3);
    expect((await api.patch(admin, `/api/usuarios/${idPreventista}`, { comisionPorcentaje: 150 })).status).toBe(400);
    const otro = await api.patch(admin, `/api/usuarios/${admin.usuarioId}`, { comisionPorcentaje: 5 });
    expect(otro.body.comisionPorcentaje).toBeNull();
  });

  it('un pedido entregado de su cartera suma a sus ventas del mes y a su comisión estimada (y al reporte)', async () => {
    const fila = async () => (await api.get(admin, '/api/reportes/preventistas')).body.filas.find((f: { nombre: string }) => f.nombre === 'Pablo Medina') ?? { pedidos: 0, cargados: 0, total: '0' };
    const antes = (await api.get(preventista, '/api/preventistas/mi-resumen')).body;
    const filaAntes = await fila();

    // Pedido cargado por el preventista y entregado: se simula la entrega con el débito en la cuenta corriente.
    const pedido = await api.post(preventista, '/api/pedidos', { comercioId: idDonPepe, lineas: lineas() });
    const total = Number(pedido.body.total);
    await e.pool.query("UPDATE pedidos SET estado = 'entregado' WHERE id = $1", [pedido.body.id]);
    await e.pool.query(
      "INSERT INTO movimientos_cuenta (distribuidora_id, comercio_id, tipo, origen, pedido_id, importe, concepto, fecha_vencimiento) SELECT distribuidora_id, comercio_id, 'debito', 'pedido', id, total, 'Pedido entregado', CURRENT_DATE + 30 FROM pedidos WHERE id = $1",
      [pedido.body.id],
    );

    const despues = (await api.get(preventista, '/api/preventistas/mi-resumen')).body;
    expect(Number(despues.ventasMes) - Number(antes.ventasMes)).toBeCloseTo(total, 2);
    expect(despues.pedidosEntregados - antes.pedidosEntregados).toBe(1);
    expect(despues.cargadosPorMi - antes.cargadosPorMi).toBe(1);
    expect(despues.comisionPorcentaje).toBe(3);
    expect(Number(despues.comisionEstimada)).toBeCloseTo(Number(despues.ventasMes) * 0.03, 2);

    const filaDespues = await fila();
    expect(filaDespues.pedidos - filaAntes.pedidos).toBe(1);
    expect(filaDespues.cargados - filaAntes.cargados).toBe(1);
    expect(Number(filaDespues.total) - Number(filaAntes.total)).toBeCloseTo(total, 2);
    expect(filaDespues.comision_pct).toBe(3);
  });

  it('si el comercio pasa a otro preventista, lo ya vendido sigue contando para el anterior', async () => {
    const antes = (await api.get(preventista, '/api/preventistas/mi-resumen')).body;
    const idOtro = Number((await e.pool.query("SELECT id FROM usuarios WHERE email = 'otro.preventista@prueba.test'")).rows[0].id);
    expect((await api.patch(admin, `/api/comercios/${idDonPepe}`, { preventistaId: idOtro })).status).toBe(200);

    const despues = (await api.get(preventista, '/api/preventistas/mi-resumen')).body;
    expect(despues.ventasMes).toBe(antes.ventasMes);
    expect(despues.visitas).toEqual([]); // la cartera sí cambia: ya no lo visita
    expect((await api.get(otroPreventista, '/api/preventistas/mi-resumen')).body.ventasMes).toBe('0.00');
    await api.patch(admin, `/api/comercios/${idDonPepe}`, { preventistaId: idPreventista });
  });

  it('cuando el preventista carga un pedido, el comercio recibe un aviso con quién lo cargó', async () => {
    const pedido = await api.post(preventista, '/api/pedidos', { comercioId: idDonPepe, lineas: lineas() });
    const { rows } = await e.pool.query('SELECT titulo FROM notificaciones WHERE usuario_id = $1 ORDER BY id DESC LIMIT 1', [pepe.usuarioId]);
    expect(rows[0].titulo).toBe(`Pablo Medina cargó el pedido #${pedido.body.numero} a tu nombre`);
  });

  it('cada pedido dice de qué preventista es y cuánta comisión le deja; el monto lo ven él y quien ve reportes', async () => {
    const pedido = await api.post(pepe, '/api/pedidos', { lineas: lineas() });
    const esperado = (Number(pedido.body.total) * 0.03).toFixed(2);

    // El administrador y el propio preventista: nombre y comisión estimada (todavía no se entregó).
    const delAdmin = (await api.get(admin, `/api/pedidos/${pedido.body.id}`)).body;
    expect(delAdmin.preventista).toEqual({ id: idPreventista, nombre: 'Pablo Medina', comision: { porcentaje: 3, monto: esperado, situacion: 'estimada' } });
    expect((await api.get(preventista, `/api/pedidos/${pedido.body.id}`)).body.preventista.comision.monto).toBe(esperado);

    // El depósito ve de quién es, pero no la plata; el comercio no ve nada de esto.
    const deposito = await iniciarSesion(e.app, 'deposito@marquez.test');
    expect((await api.get(deposito, `/api/pedidos/${pedido.body.id}`)).body.preventista).toEqual({ id: idPreventista, nombre: 'Pablo Medina' });
    expect((await api.get(pepe, `/api/pedidos/${pedido.body.id}`)).body.preventista).toBeUndefined();

    // En su lista, el preventista ve la comisión de cada pedido; si se entrega, pasa a «ganada».
    const enLista = (await api.get(preventista, '/api/pedidos')).body.datos.find((p: { id: number }) => p.id === pedido.body.id);
    expect(enLista.miComision).toEqual({ porcentaje: 3, monto: esperado, situacion: 'estimada' });
    await e.pool.query("UPDATE pedidos SET estado = 'entregado' WHERE id = $1", [pedido.body.id]);
    expect((await api.get(admin, `/api/pedidos/${pedido.body.id}`)).body.preventista.comision.situacion).toBe('ganada');
  });

  it('un pedido cancelado no deja comisión', async () => {
    const pedido = await api.post(preventista, '/api/pedidos', { comercioId: idDonPepe, lineas: lineas() });
    await api.post(preventista, `/api/pedidos/${pedido.body.id}/cancelar`, { motivo: 'Se arrepintió' });
    expect((await api.get(admin, `/api/pedidos/${pedido.body.id}`)).body.preventista.comision).toEqual({ porcentaje: 3, monto: '0.00', situacion: 'sin_comision' });
  });
});

describe('asignar la cartera: aviso, zona o comercio puntual', () => {
  const ultimoAviso = async (usuarioId: number) => (await e.pool.query("SELECT titulo, mensaje, link FROM notificaciones WHERE usuario_id = $1 AND tipo = 'comercio_asignado' ORDER BY id DESC LIMIT 1", [usuarioId])).rows[0];

  it('al asignarle un comercio a mano (sin importar su zona), el preventista recibe un aviso', async () => {
    const idOtro = Number((await e.pool.query("SELECT id FROM usuarios WHERE email = 'otro.preventista@prueba.test'")).rows[0].id);
    const res = await api.patch(admin, `/api/comercios/${idEsquina}`, { preventistaId: idOtro });
    expect(res.status).toBe(200);
    expect(await ultimoAviso(idOtro)).toMatchObject({ titulo: 'Te asignaron a Kiosco La Esquina', link: '/' });
    // Volver a guardar lo mismo no repite el aviso.
    const antes = Number((await e.pool.query("SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = $1 AND tipo = 'comercio_asignado'", [idOtro])).rows[0].n);
    await api.patch(admin, `/api/comercios/${idEsquina}`, { preventistaId: idOtro });
    expect(Number((await e.pool.query("SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = $1 AND tipo = 'comercio_asignado'", [idOtro])).rows[0].n)).toBe(antes);
  });

  it('por zona: por defecto solo toma los que no tienen preventista y manda un único aviso', async () => {
    const idOtro = Number((await e.pool.query("SELECT id FROM usuarios WHERE email = 'otro.preventista@prueba.test'")).rows[0].id);
    const zona = Number((await e.pool.query('SELECT id FROM zonas ORDER BY id LIMIT 1')).rows[0].id);
    await e.pool.query('UPDATE comercios SET preventista_id = NULL WHERE zona_id = $1', [zona]);
    await e.pool.query('UPDATE comercios SET preventista_id = $2 WHERE id = (SELECT MIN(id) FROM comercios WHERE zona_id = $1 AND activo)', [zona, idPreventista]);
    const activos = Number((await e.pool.query('SELECT COUNT(*) AS n FROM comercios WHERE zona_id = $1 AND activo', [zona])).rows[0].n);
    expect(activos).toBeGreaterThan(1);

    const res = await api.post(admin, '/api/comercios/asignar-zona', { zonaId: zona, preventistaId: idOtro });
    expect(res.status).toBe(200);
    expect(res.body.asignados).toBe(activos - 1); // el que ya tenía preventista no se pisa
    expect((await e.pool.query('SELECT COUNT(*) AS n FROM comercios WHERE zona_id = $1 AND preventista_id = $2', [zona, idPreventista])).rows[0].n).toBe('1');
    expect((await ultimoAviso(idOtro)).titulo).toMatch(new RegExp(`^Te asignaron ${activos - 1} comercios`));

    // Con «todos», se pisan también los que ya tenían.
    const todos = await api.post(admin, '/api/comercios/asignar-zona', { zonaId: zona, preventistaId: idOtro, soloSinPreventista: false });
    expect(todos.body.asignados).toBe(1);
    expect((await e.pool.query('SELECT COUNT(*) AS n FROM comercios WHERE zona_id = $1 AND activo AND preventista_id = $2', [zona, idOtro])).rows[0].n).toBe(String(activos));
  });

  it('valida la zona y el preventista, y solo lo hace quien gestiona comercios', async () => {
    expect((await api.post(admin, '/api/comercios/asignar-zona', { zonaId: 999999, preventistaId: idPreventista })).status).toBe(404);
    const zona = Number((await e.pool.query('SELECT id FROM zonas ORDER BY id LIMIT 1')).rows[0].id);
    expect((await api.post(admin, '/api/comercios/asignar-zona', { zonaId: zona, preventistaId: admin.usuarioId })).status).toBe(400);
    expect((await api.post(preventista, '/api/comercios/asignar-zona', { zonaId: zona, preventistaId: idPreventista })).status).toBe(403);
  });

  it('con preventistaId null se quita la asignación de la zona', async () => {
    const zona = Number((await e.pool.query('SELECT id FROM zonas ORDER BY id LIMIT 1')).rows[0].id);
    const res = await api.post(admin, '/api/comercios/asignar-zona', { zonaId: zona, preventistaId: null, soloSinPreventista: false });
    expect(res.status).toBe(200);
    expect((await e.pool.query('SELECT COUNT(*) AS n FROM comercios WHERE zona_id = $1 AND preventista_id IS NOT NULL', [zona])).rows[0].n).toBe('0');
  });
});
