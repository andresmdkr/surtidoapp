import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BloqueIA, ClienteIA, PedidoIA, RespuestaIA } from '../src/servicios/anthropic.js';
import { ErrorInterprete } from '../src/servicios/interprete-de-pedidos.js';
import { conToken, crearEntorno, type Entorno, type SesionDePrueba, iniciarSesion } from './ayudantes.js';

class ClienteDePrueba implements ClienteIA {
  readonly disponible = true;
  pedidos: PedidoIA[] = [];
  constructor(private guion: () => RespuestaIA | Error) {}
  async mensajes(pedido: PedidoIA): Promise<RespuestaIA> {
    this.pedidos.push(pedido);
    const r = this.guion();
    if (r instanceof Error) throw r;
    return r;
  }
}
const usa = (input: unknown): RespuestaIA => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u1', name: 'leer_etiqueta', input }] });
// Los primeros bytes de un PNG: alcanza para que el servidor lo reconozca como imagen.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

describe('producto desde una foto (lectura de etiqueta)', () => {
  let e: Entorno;
  let admin: SesionDePrueba;
  let vendedor: SesionDePrueba;
  let categoria: { id: number; nombre: string };
  beforeAll(async () => {
    e = await crearEntorno();
    admin = await iniciarSesion(e.app, 'admin@marquez.test');
    vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    const { rows } = await e.pool.query('SELECT id, nombre FROM categorias WHERE distribuidora_id = (SELECT distribuidora_id FROM usuarios WHERE email = $1) ORDER BY id LIMIT 1', ['admin@marquez.test']);
    categoria = rows[0];
  });
  afterAll(async () => {
    await e.cerrar();
  });
  const leer = (cliente: ClienteIA, s: SesionDePrueba, cuerpo: Buffer = PNG, tipo = 'image/png') =>
    request(e.crearApp({ clienteIA: cliente })).post('/api/productos/leer-etiqueta').set(conToken(s.token)).set('Content-Type', tipo).send(cuerpo);

  it('sin clave de la API no se ofrece y no lee', async () => {
    expect((await request(e.app).get('/api/productos/leer-etiqueta').set(conToken(admin.token))).body).toEqual({ disponible: false });
    const res = await request(e.app).post('/api/productos/leer-etiqueta').set(conToken(admin.token)).set('Content-Type', 'image/png').send(PNG);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('ASISTENTE_NO_ACTIVADO');
  });

  it('manda la foto al modelo con las categorías de la distribuidora y devuelve los datos propuestos; deja auditoría', async () => {
    const cliente = new ClienteDePrueba(() => usa({ legible: true, nombre: 'Yerba Mate Playadito Suave 1 kg', descripcion: 'Yerba mate con palo, suave.', categoria: categoria.nombre.toUpperCase(), unidadesPorBulto: 10 }));
    const res = await leer(cliente, admin);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ legible: true, motivo: null, nombre: 'Yerba Mate Playadito Suave 1 kg', descripcion: 'Yerba mate con palo, suave.', categoriaId: categoria.id, unidadesPorBulto: 10 });
    const pedido = cliente.pedidos[0]!;
    expect(pedido.tool_choice).toEqual({ type: 'tool', name: 'leer_etiqueta' });
    expect(pedido.system).toContain(categoria.nombre);
    const contenido = pedido.messages[0]!.content as BloqueIA[];
    expect(contenido[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } });
    const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'asistente.leer_etiqueta' ORDER BY id DESC LIMIT 1");
    expect(rows[0].datos).toEqual({ legible: true });
  });

  it('descarta una categoría inventada y avisa cuando la foto no muestra un producto', async () => {
    const inventada = await leer(new ClienteDePrueba(() => usa({ legible: true, nombre: 'Algo 500 g', categoria: 'Categoría que no existe' })), admin);
    expect(inventada.body).toMatchObject({ legible: true, nombre: 'Algo 500 g', categoriaId: null });
    const ilegible = await leer(new ClienteDePrueba(() => usa({ legible: false, motivo: 'La foto está movida.', nombre: 'No debería usarse' })), admin);
    expect(ilegible.body).toEqual({ legible: false, motivo: 'La foto está movida.', nombre: null, descripcion: null, categoriaId: null, unidadesPorBulto: null });
  });

  it('rechaza lo que no es una imagen de verdad, quien no gestiona productos y los fallos del modelo con un error claro', async () => {
    const falsa = await leer(new ClienteDePrueba(() => usa({ legible: true, nombre: 'X1' })), admin, Buffer.from('esto no es una imagen, aunque diga image/png'));
    expect(falsa.status).toBe(400);
    expect((await leer(new ClienteDePrueba(() => usa({ legible: true, nombre: 'X1' })), vendedor)).status).toBe(403);
    const caido = await leer(new ClienteDePrueba(() => new ErrorInterprete('RECHAZADO', 'rechazado')), admin);
    expect(caido.status).toBe(502);
    const raro = await leer(new ClienteDePrueba(() => usa({ nombre: 'sin el campo legible' })), admin);
    expect(raro.status).toBe(502);
  });
});
