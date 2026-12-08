import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearInterpreteAnthropic, ErrorInterprete, type Interpretacion, type InterpretePedidos, type ProductoParaInterpretar } from '../src/servicios/interprete-de-pedidos.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

/** Un intérprete controlado por la prueba. */
class InterpreteDePrueba implements InterpretePedidos {
  readonly disponible = true;
  respuesta: Interpretacion | Error = { lineas: [], dudas: [], noEncontrado: [] };
  consultas: { texto: string; catalogo: ProductoParaInterpretar[] }[] = [];
  async interpretar(texto: string, catalogo: ProductoParaInterpretar[]): Promise<Interpretacion> {
    this.consultas.push({ texto, catalogo });
    if (this.respuesta instanceof Error) throw this.respuesta;
    return this.respuesta;
  }
}

describe('pedido por texto (API)', () => {
  let e: Entorno;
  let admin: SesionDePrueba;
  let n = 0;
  beforeAll(async () => {
    e = await crearEntorno();
    admin = await iniciarSesion(e.app, 'admin@marquez.test');
  });
  afterAll(async () => {
    await e.cerrar();
  });
  const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);
  const nuevoComercio = async () => {
    n++;
    const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, limite_credito) VALUES ($1, $2, NULL) RETURNING id', [await distribuidoraId(), `Comercio por texto ${n}`]);
    await insertarUsuario(e.pool, { email: `portexto${n}@example.com`, rol: 'comercio', comercioId: rows[0].id });
    return iniciarSesion(e.app, `portexto${n}@example.com`);
  };
  const nuevoProducto = async (nombre: string, extra: { activo?: boolean; unidad?: string; bulto?: number } = {}): Promise<number> =>
    (await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock, activo, unidad_venta, unidades_por_bulto) VALUES ($1, $2, 1000, 21, 100, $3, $4, $5) RETURNING id', [await distribuidoraId(), nombre, extra.activo ?? true, extra.unidad ?? 'unidad', extra.bulto ?? 1])).rows[0].id;
  const conInterprete = (interprete: InterpretePedidos) => e.crearApp({ interprete });
  const texto = (app: ReturnType<typeof conInterprete>, s: SesionDePrueba, cuerpo: object) => request(app).post('/api/sugerencias/texto').set(conToken(s.token)).send(cuerpo);

  it('sin clave de la API la función no se ofrece y el resto de la aplicación sigue igual', async () => {
    const s = await nuevoComercio();
    expect((await request(e.app).get('/api/sugerencias/capacidades').set(conToken(s.token))).body).toEqual({ pedidoPorTexto: false });
    const res = await texto(e.app, s, { texto: '2 coca' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PEDIDO_POR_TEXTO_NO_DISPONIBLE');
  });

  it('traduce lo escrito a productos del catálogo: líneas, dudas y lo que no encontró; descarta lo inventado y junta los repetidos', async () => {
    const interprete = new InterpreteDePrueba();
    const app = conInterprete(interprete);
    const s = await nuevoComercio();
    const [yerba, coca, cocaZero, baja] = [await nuevoProducto('Yerba mate Playadito 1 kg'), await nuevoProducto('Coca-Cola 2,25 L', { unidad: 'pack', bulto: 6 }), await nuevoProducto('Coca-Cola Sin Azúcar 2,25 L'), await nuevoProducto('Producto dado de baja', { activo: false })];
    expect((await request(app).get('/api/sugerencias/capacidades').set(conToken(s.token))).body).toEqual({ pedidoPorTexto: true });
    interprete.respuesta = {
      lineas: [
        { productoId: yerba, cantidad: 2, texto: 'dos yerbas' },
        { productoId: yerba, cantidad: 1, texto: 'otra yerba' }, // repetido: se suma
        { productoId: 999_999, cantidad: 5, texto: 'algo inventado' }, // no existe: se descarta
        { productoId: baja, cantidad: 1, texto: 'el que está de baja' }, // inactivo: se descarta
      ],
      dudas: [
        { texto: 'coca', cantidad: 3, opciones: [coca, cocaZero, 999_999] }, // la inventada se descarta
        { texto: 'la otra coca', cantidad: 1, opciones: [cocaZero, 999_998] }, // queda una sola opción: pasa a ser línea
      ],
      noEncontrado: ['  repuesto de moto  '],
    };
    const res = await texto(app, s, { texto: '  dos yerbas, otra yerba, 3 coca y la otra coca, un repuesto de moto  ' });
    expect(res.status).toBe(200);
    expect(res.body.lineas.map((l: { producto: { id: number }; cantidad: number; texto: string }) => [l.producto.id, l.cantidad, l.texto])).toEqual([
      [yerba, 3, 'dos yerbas + otra yerba'],
      [cocaZero, 1, 'la otra coca'],
    ]);
    expect(res.body.lineas[0].producto).toMatchObject({ nombre: 'Yerba mate Playadito 1 kg', precio: '1000.00' });
    expect(res.body.lineas[0].producto).not.toHaveProperty('stock'); // el comercio no ve cantidades de stock
    // «coca» sigue siendo una duda entre las dos opciones reales (la inventada se descartó).
    expect(res.body.dudas).toHaveLength(1);
    expect(res.body.dudas[0]).toMatchObject({ texto: 'coca', cantidad: 3 });
    expect(res.body.dudas[0].opciones.map((p: { id: number }) => p.id)).toEqual([coca, cocaZero]);
    expect(res.body.noEncontrado).toEqual(['repuesto de moto']);
    // Al modelo solo se le pasa el catálogo activo, con la presentación de cada producto.
    const catalogo = interprete.consultas.at(-1)!.catalogo;
    expect(catalogo.find((p) => p.id === coca)).toMatchObject({ presentacion: 'Pack x 6' });
    expect(catalogo.some((p) => p.id === baja)).toBe(false);
    expect(interprete.consultas.at(-1)!.texto).toBe('dos yerbas, otra yerba, 3 coca y la otra coca, un repuesto de moto');
  });

  it('una duda con dos o más opciones se devuelve para que la persona elija', async () => {
    const interprete = new InterpreteDePrueba();
    const app = conInterprete(interprete);
    const s = await nuevoComercio();
    const [a, b] = [await nuevoProducto('Fanta Naranja 2,25 L'), await nuevoProducto('Fanta Sin Azúcar 2,25 L')];
    interprete.respuesta = { lineas: [], dudas: [{ texto: 'fanta', cantidad: 2, opciones: [a, b] }], noEncontrado: [] };
    const res = await texto(app, s, { texto: '2 fanta' });
    expect(res.body.dudas).toHaveLength(1);
    expect(res.body.dudas[0]).toMatchObject({ texto: 'fanta', cantidad: 2 });
    expect(res.body.dudas[0].opciones.map((p: { id: number }) => p.id)).toEqual([a, b]);
  });

  it('valida el texto, limita las consultas y solo lo usa quien carga pedidos (no el repartidor); si el asistente falla, lo explica', async () => {
    const interprete = new InterpreteDePrueba();
    const app = conInterprete(interprete);
    const s = await nuevoComercio();
    expect((await texto(app, s, { texto: ' ' })).status).toBe(400);
    expect((await texto(app, s, {})).status).toBe(400);
    expect((await texto(app, s, { texto: 'x'.repeat(801) })).status).toBe(400);
    const repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
    expect((await texto(app, repartidor, { texto: '2 coca' })).status).toBe(403);
    // El personal que carga pedidos (preventista, vendedor, administrador) también puede usarlo al tomar un pedido.
    expect((await texto(app, admin, { texto: '2 coca' })).status).toBe(200);
    expect((await request(app).post('/api/sugerencias/texto').send({ texto: '2 coca' })).status).toBe(401);

    interprete.respuesta = new ErrorInterprete('RECHAZADO', 'El asistente rechazó la consulta (401): invalid x-api-key');
    const falla = await texto(app, s, { texto: '2 coca' });
    expect(falla.status).toBe(502);
    expect(falla.body.error.codigo).toBe('ASISTENTE_NO_DISPONIBLE');
    expect(falla.body.error.mensaje).not.toContain('x-api-key'); // el detalle técnico no le llega al comercio

    interprete.respuesta = { lineas: [], dudas: [], noEncontrado: [] };
    let ultimo = 0;
    for (let i = 0; i < 25 && ultimo !== 429; i++) ultimo = (await texto(app, s, { texto: '2 coca' })).status;
    expect(ultimo).toBe(429);
  });
});

describe('cliente de la API de Anthropic', () => {
  const catalogo: ProductoParaInterpretar[] = [
    { id: 7, nombre: 'Yerba mate Playadito 1 kg', presentacion: 'Caja x 10', codigo: 'YER-PLA' },
    { id: 8, nombre: 'Coca-Cola 2,25 L', presentacion: 'Pack x 6', codigo: null },
  ];
  const respuestaOk = (input: unknown): Response => new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', name: 'armar_pedido', input }] }), { status: 200, headers: { 'content-type': 'application/json' } });

  it('manda el catálogo y el pedido con la clave, obliga a responder con la herramienta y devuelve lo interpretado', async () => {
    let pedido: { url: string; init: RequestInit } | null = null;
    const interprete = crearInterpreteAnthropic({
      clave: 'sk-ant-de-prueba',
      modelo: 'claude-haiku-5-5',
      fetchFn: (async (url: string, init: RequestInit) => {
        pedido = { url, init };
        return respuestaOk({ lineas: [{ productoId: 7, cantidad: 2, texto: 'dos yerbas' }], dudas: [], noEncontrado: [] });
      }) as unknown as typeof fetch,
    });
    const res = await interprete.interpretar('dos yerbas', catalogo);
    expect(res).toEqual({ lineas: [{ productoId: 7, cantidad: 2, texto: 'dos yerbas' }], dudas: [], noEncontrado: [] });
    expect(pedido!.url).toBe('https://api.anthropic.com/v1/messages');
    expect((pedido!.init.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-de-prueba');
    expect((pedido!.init.headers as Record<string, string>)['anthropic-version']).toBe('2023-06-01');
    const cuerpo = JSON.parse(pedido!.init.body as string);
    expect(cuerpo).toMatchObject({ model: 'claude-haiku-5-5', tool_choice: { type: 'tool', name: 'armar_pedido' } });
    expect(cuerpo.tools[0].name).toBe('armar_pedido');
    expect(cuerpo.messages[0].content).toContain('7 | Yerba mate Playadito 1 kg | Caja x 10 | cód. YER-PLA');
    expect(cuerpo.messages[0].content).toContain('8 | Coca-Cola 2,25 L | Pack x 6');
    expect(cuerpo.messages[0].content).toContain('dos yerbas');
  });

  it('si la clave no está atada a un workspace, manda el id del workspace configurado', async () => {
    let encabezados: Record<string, string> = {};
    const fetchFn = (async (_url: string, init: RequestInit) => {
      encabezados = init.headers as Record<string, string>;
      return respuestaOk({ lineas: [], dudas: [], noEncontrado: [] });
    }) as unknown as typeof fetch;
    await crearInterpreteAnthropic({ clave: 'k', modelo: 'm', fetchFn }).interpretar('x', catalogo);
    expect(encabezados).not.toHaveProperty('anthropic-workspace-id');
    await crearInterpreteAnthropic({ clave: 'k', modelo: 'm', workspaceId: 'wrkspc_123', fetchFn }).interpretar('x', catalogo);
    expect(encabezados['anthropic-workspace-id']).toBe('wrkspc_123');
  });

  it('distingue una consulta rechazada, una respuesta inválida y la falta de conexión', async () => {
    const con = (fetchFn: typeof fetch) => crearInterpreteAnthropic({ clave: 'k', modelo: 'm', fetchFn });
    await expect(con((async () => new Response('{"error":"sin saldo"}', { status: 400 })) as unknown as typeof fetch).interpretar('x', catalogo)).rejects.toMatchObject({ codigo: 'RECHAZADO' });
    await expect(con((async () => respuestaOk({ lineas: 'no es una lista' })) as unknown as typeof fetch).interpretar('x', catalogo)).rejects.toMatchObject({ codigo: 'RESPUESTA_INVALIDA' });
    await expect(con((async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'hola' }] }))) as unknown as typeof fetch).interpretar('x', catalogo)).rejects.toMatchObject({ codigo: 'RESPUESTA_INVALIDA' });
    await expect(con((async () => { throw new Error('ECONNRESET'); }) as unknown as typeof fetch).interpretar('x', catalogo)).rejects.toMatchObject({ codigo: 'SIN_CONEXION' });
  });
});
