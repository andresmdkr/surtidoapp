import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BloqueIA, ClienteIA, PedidoIA, RespuestaIA } from '../src/servicios/anthropic.js';
import { ErrorInterprete } from '../src/servicios/interprete-de-pedidos.js';
import { conToken, crearEntorno, type Entorno, type SesionDePrueba, iniciarSesion } from './ayudantes.js';

/** Un cliente de la IA de mentira: responde lo que le diga la prueba y guarda cada consulta que recibe. */
class ClienteDePrueba implements ClienteIA {
  readonly disponible = true;
  pedidos: PedidoIA[] = [];
  constructor(private guion: (pedido: PedidoIA, vuelta: number) => RespuestaIA | Error) {}
  async mensajes(pedido: PedidoIA): Promise<RespuestaIA> {
    // Se guarda una copia: el servicio sigue agregando mensajes a la misma lista.
    this.pedidos.push({ ...pedido, messages: structuredClone(pedido.messages) });
    const r = this.guion(pedido, this.pedidos.length - 1);
    if (r instanceof Error) throw r;
    return r;
  }
}
const usa = (nombre: string, input: unknown = {}, id = `u${nombre}`): RespuestaIA => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: nombre, input }] });
const resultadosDe = (pedido: PedidoIA): Extract<BloqueIA, { type: 'tool_result' }>[] => {
  const ultimo = pedido.messages.at(-1)!;
  return Array.isArray(ultimo.content) ? ultimo.content.filter((b): b is Extract<BloqueIA, { type: 'tool_result' }> => b.type === 'tool_result') : [];
};

describe('asistente de gestión', () => {
  let e: Entorno;
  let admin: SesionDePrueba;
  let vendedor: SesionDePrueba;
  let comercio: SesionDePrueba;
  beforeAll(async () => {
    e = await crearEntorno();
    admin = await iniciarSesion(e.app, 'admin@marquez.test');
    vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
  });
  afterAll(async () => {
    await e.cerrar();
  });
  const preguntar = (cliente: ClienteIA, s: SesionDePrueba, cuerpo: object) => request(e.crearApp({ clienteIA: cliente })).post('/api/asistente/preguntar').set(conToken(s.token)).send(cuerpo);

  it('sin clave de la API el asistente no se ofrece y no responde', async () => {
    expect((await request(e.app).get('/api/asistente/capacidades').set(conToken(admin.token))).body).toEqual({ disponible: false });
    const res = await request(e.app).post('/api/asistente/preguntar').set(conToken(admin.token)).send({ pregunta: '¿cuánto vendimos?' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('ASISTENTE_NO_ACTIVADO');
  });

  it('consulta los datos reales con una herramienta, se los devuelve al modelo y entrega su respuesta con tabla; deja auditoría', async () => {
    const cliente = new ClienteDePrueba((_p, vuelta) =>
      vuelta === 0
        ? usa('ventas', { agrupar: 'semana' })
        : usa('responder', { mensaje: 'Vendieron bien.', tabla: { titulo: 'Ventas por semana', columnas: ['Semana', 'Total'], filas: [{ celdas: ['06/10/2026', '$1.000'] }, { celdas: ['13/10/2026', '$2.000'], comercioId: 5 }] }, seguimientos: ['¿Y el mes pasado?'] }),
    );
    const res = await preguntar(cliente, admin, { pregunta: '¿Cómo vendimos por semana?' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ mensaje: 'Vendieron bien.', consultadas: ['Ventas por período'], seguimientos: ['¿Y el mes pasado?'] });
    expect(res.body.tabla).toEqual({ titulo: 'Ventas por semana', columnas: ['Semana', 'Total'], filas: [{ celdas: ['06/10/2026', '$1.000'], comercioId: null }, { celdas: ['13/10/2026', '$2.000'], comercioId: 5 }] });

    // La primera consulta lleva las reglas, la fecha de hoy y las herramientas; obliga a usar alguna herramienta.
    const primera = cliente.pedidos[0]!;
    expect(primera.system).toContain('Fecha de hoy');
    expect(primera.system).toContain('Nunca inventes números');
    expect(primera.tool_choice).toEqual({ type: 'any' });
    expect(primera.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['ventas', 'deudores', 'stock_bajo', 'responder']));
    // La segunda lleva lo que devolvió la herramienta, que son datos reales de la base (columnas y filas).
    const datos = JSON.parse(resultadosDe(cliente.pedidos[1]!)[0]!.content);
    expect(datos.columnas).toContain('Pedidos');
    expect(datos.filas.length).toBeGreaterThan(0);

    const auditoria = (await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'asistente.consulta' ORDER BY id DESC LIMIT 1")).rows[0];
    expect(auditoria.datos).toMatchObject({ pregunta: '¿Cómo vendimos por semana?', consultas: ['Ventas por período'] });
  });

  it('todas las consultas funcionan contra la base (ninguna falla) y respetan el rol: el vendedor no recibe las de stock', async () => {
    const nombres = ['resumen_del_mes', 'ventas', 'productos_mas_vendidos', 'comercios_que_mas_compran', 'ventas_por_zona', 'ventas_perdidas', 'faltantes_de_stock', 'deudores', 'resumen_de_cobranzas', 'stock_bajo', 'pedidos_en_curso', 'comercios_que_dejaron_de_pedir'];
    const cliente = new ClienteDePrueba((_p, vuelta) => (vuelta === 0 ? { stop_reason: 'tool_use', content: nombres.map((n) => ({ type: 'tool_use', id: `id-${n}`, name: n, input: {} })) } : usa('responder', { mensaje: 'Listo.' })));
    expect((await preguntar(cliente, admin, { pregunta: 'todo' })).status).toBe(200);
    const resultados = resultadosDe(cliente.pedidos[1]!);
    expect(resultados).toHaveLength(nombres.length);
    for (const r of resultados) expect(r.is_error, `${r.tool_use_id}: ${r.content.slice(0, 200)}`).toBeUndefined();

    // El vendedor no tiene permiso de stock: la herramienta ni se le ofrece, y si el modelo la pide igual, se rechaza.
    const delVendedor = new ClienteDePrueba((_p, vuelta) => (vuelta === 0 ? usa('stock_bajo') : usa('responder', { mensaje: 'No puedo.' })));
    expect((await preguntar(delVendedor, vendedor, { pregunta: '¿qué falta?' })).status).toBe(200);
    expect(delVendedor.pedidos[0]!.tools.map((t) => t.name)).not.toContain('stock_bajo');
    expect(delVendedor.pedidos[0]!.tools.map((t) => t.name)).toContain('deudores');
    expect(resultadosDe(delVendedor.pedidos[1]!)[0]).toMatchObject({ is_error: true });
  });

  it('una consulta con parámetros inválidos o inexistente se le informa al modelo para que corrija, sin romper', async () => {
    const cliente = new ClienteDePrueba((_p, vuelta) => (vuelta === 0 ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'ventas', input: { desde: 'ayer' } }, { type: 'tool_use', id: 'b', name: 'borrar_todo', input: {} }] } : usa('responder', { mensaje: 'Corregido.' })));
    expect((await preguntar(cliente, admin, { pregunta: 'ventas de ayer' })).status).toBe(200);
    const [a, b] = resultadosDe(cliente.pedidos[1]!);
    expect(a).toMatchObject({ is_error: true });
    expect(b).toMatchObject({ is_error: true });
    expect(b!.content).toContain('no existe');
  });

  it('el historial se manda como texto (empezando por la persona), y la pregunta y el historial se validan', async () => {
    const cliente = new ClienteDePrueba(() => usa('responder', { mensaje: 'Ok.' }));
    await preguntar(cliente, admin, { pregunta: 'y el mes pasado?', historial: [{ rol: 'asistente', texto: 'respuesta suelta' }, { rol: 'usuario', texto: '¿cuánto vendimos?' }, { rol: 'asistente', texto: 'Vendimos $1.000.' }] });
    expect(cliente.pedidos[0]!.messages.map((m) => [m.role, m.content])).toEqual([['user', '¿cuánto vendimos?'], ['assistant', 'Vendimos $1.000.'], ['user', 'y el mes pasado?']]);
    expect((await preguntar(cliente, admin, { pregunta: ' ' })).status).toBe(400);
    expect((await preguntar(cliente, admin, { pregunta: 'x'.repeat(501) })).status).toBe(400);
    expect((await preguntar(cliente, admin, {})).status).toBe(400);
    expect((await preguntar(cliente, admin, { pregunta: 'hola', historial: [{ rol: 'otro', texto: 'x' }] })).status).toBe(400);
  });

  it('solo lo usa quien puede ver los reportes; un comercio no', async () => {
    const cliente = new ClienteDePrueba(() => usa('responder', { mensaje: 'Ok.' }));
    expect((await preguntar(cliente, comercio, { pregunta: 'hola' })).status).toBe(403);
    expect((await request(e.crearApp({ clienteIA: cliente })).post('/api/asistente/preguntar').send({ pregunta: 'hola' })).status).toBe(401);
    expect(cliente.pedidos).toHaveLength(0);
  });

  it('si el modelo no termina, se corta; si falla o responde algo inválido, se explica sin mostrar detalles técnicos; y hay límite por hora', async () => {
    const eterno = new ClienteDePrueba(() => usa('pedidos_en_curso'));
    const corta = await preguntar(eterno, admin, { pregunta: 'dale' });
    expect(corta.status).toBe(502);
    expect(eterno.pedidos).toHaveLength(6); // no sigue indefinidamente

    const caido = new ClienteDePrueba(() => new ErrorInterprete('RECHAZADO', 'rechazó (401): invalid x-api-key'));
    const falla = await preguntar(caido, admin, { pregunta: 'hola' });
    expect(falla.status).toBe(502);
    expect(falla.body.error.codigo).toBe('ASISTENTE_NO_DISPONIBLE');
    expect(falla.body.error.mensaje).not.toContain('x-api-key');

    const invalido = new ClienteDePrueba(() => usa('responder', { tabla: null }));
    expect((await preguntar(invalido, admin, { pregunta: 'hola' })).status).toBe(502);

    const rapido = new ClienteDePrueba(() => usa('responder', { mensaje: 'Ok.' }));
    const app = e.crearApp({ clienteIA: rapido }); // el límite se cuenta dentro de un mismo servidor
    let ultimo = 0;
    for (let i = 0; i < 45 && ultimo !== 429; i++) ultimo = (await request(app).post('/api/asistente/preguntar').set(conToken(vendedor.token)).send({ pregunta: 'hola' })).status;
    expect(ultimo).toBe(429);
  });
});
