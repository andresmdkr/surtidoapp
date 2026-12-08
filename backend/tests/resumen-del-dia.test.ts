import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ClienteIA, PedidoIA, RespuestaIA } from '../src/servicios/anthropic.js';
import { ErrorInterprete } from '../src/servicios/interprete-de-pedidos.js';
import { conToken, crearEntorno, type Entorno, type SesionDePrueba, iniciarSesion } from './ayudantes.js';

class ClienteDePrueba implements ClienteIA {
  readonly disponible = true;
  pedidos: PedidoIA[] = [];
  constructor(private guion: (pedido: PedidoIA) => RespuestaIA | Error) {}
  async mensajes(pedido: PedidoIA): Promise<RespuestaIA> {
    this.pedidos.push(pedido);
    const r = this.guion(pedido);
    if (r instanceof Error) throw r;
    return r;
  }
}
const usa = (nombre: string, input: unknown): RespuestaIA => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u1', name: nombre, input }] });

describe('resumen del día del asistente', () => {
  let e: Entorno;
  let admin: SesionDePrueba;
  let vendedor: SesionDePrueba;
  let deposito: SesionDePrueba;
  let comercio: SesionDePrueba;
  beforeAll(async () => {
    e = await crearEntorno();
    admin = await iniciarSesion(e.app, 'admin@marquez.test');
    vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    deposito = await iniciarSesion(e.app, 'deposito@marquez.test');
    comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
  });
  afterAll(async () => {
    await e.cerrar();
  });

  it('sin el modelo igual se arma con los datos reales (por reglas) y no gasta nada', async () => {
    const res = await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.redactadoPor).toBe('reglas');
    expect(res.body.resumen).toEqual(expect.any(String));
    const ids: string[] = res.body.prioridades.map((p: { id: string }) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['ventas']));
    for (const p of res.body.prioridades) {
      expect(p.texto).toEqual(expect.any(String));
      expect(p.detalle).toEqual(expect.any(String));
    }
  });

  it('el modelo ordena y redacta, pero solo con las novedades que el sistema detectó (ids inventados se ignoran, los que faltan se agregan)', async () => {
    const base = await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
    const ids: string[] = base.body.prioridades.map((p: { id: string }) => p.id);
    expect(ids.length).toBeGreaterThan(1);
    const ultimo = ids.at(-1)!;
    const cliente = new ClienteDePrueba(() => usa('redactar_resumen', { resumen: 'Hoy hay que cobrar.', prioridades: [{ id: ultimo, texto: 'Esto primero.' }, { id: 'inventado-9', texto: 'No existe.' }] }));
    const res = await request(e.crearApp({ clienteIA: cliente })).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ redactadoPor: 'ia', resumen: 'Hoy hay que cobrar.' });
    const idsIA: string[] = res.body.prioridades.map((p: { id: string }) => p.id);
    expect(idsIA[0]).toBe(ultimo);
    expect(res.body.prioridades[0].texto).toBe('Esto primero.');
    expect([...idsIA].sort()).toEqual([...ids].sort());
    expect(cliente.pedidos[0]!.tool_choice).toEqual({ type: 'tool', name: 'redactar_resumen' });
  });

  it('si el modelo falla, devuelve igual el resumen por reglas; y se guarda un rato (actualizar vuelve a consultar)', async () => {
    const cliente = new ClienteDePrueba(() => new ErrorInterprete('SIN_CONEXION', 'sin conexión'));
    const app = e.crearApp({ clienteIA: cliente });
    const a = await request(app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
    expect(a.status).toBe(200);
    expect(a.body.redactadoPor).toBe('reglas');
    expect(cliente.pedidos).toHaveLength(1);
    await request(app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
    expect(cliente.pedidos).toHaveLength(1); // se reutilizó
    await request(app).get('/api/asistente/resumen-del-dia?actualizar=1').set(conToken(admin.token));
    expect(cliente.pedidos).toHaveLength(2);
  });

  it('quien no puede ver reportes (depósito, comercio) no puede pedirlo; el vendedor sí lo ve', async () => {
    const v = await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(vendedor.token));
    expect(v.status).toBe(200);
    expect((await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(deposito.token))).status).toBe(403);
    expect((await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(comercio.token))).status).toBe(403);
  });

  describe('mensaje de WhatsApp', () => {
    const redactor = () => new ClienteDePrueba(() => usa('redactar_mensaje', { mensaje: 'Hola, ¿cómo andás? Te escribimos para coordinar el pago. ¡Gracias!' }));
    const pedirMensaje = (cliente: ClienteIA, s: SesionDePrueba, cuerpo: object) => request(e.crearApp({ clienteIA: cliente })).post('/api/asistente/mensaje').set(conToken(s.token)).send(cuerpo);

    it('redacta un recordatorio de pago con los datos reales del comercio y deja auditoría', async () => {
      const resumen = await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
      const cobro = resumen.body.prioridades.find((p: { accion: { motivo?: string } | null }) => p.accion?.motivo === 'cobranza');
      expect(cobro).toBeDefined();
      const cliente = redactor();
      const res = await pedirMensaje(cliente, admin, { comercioId: cobro.accion.comercioId, motivo: 'cobranza', tono: 'firme' });
      expect(res.status).toBe(200);
      expect(res.body.mensaje).toContain('coordinar el pago');
      expect(res.body.comercio.id).toBe(cobro.accion.comercioId);
      const pedido = cliente.pedidos[0]!;
      expect(pedido.system).toContain('firme');
      expect(pedido.messages[0]!.content).toContain('deudaVencida');
      const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'asistente.mensaje' ORDER BY id DESC LIMIT 1");
      expect(rows[0].datos).toMatchObject({ motivo: 'cobranza', tono: 'firme' });
    });

    it('rechaza cobrarle a quien no debe, comercios de otra cuenta y datos mal formados', async () => {
      const { rows } = await e.pool.query('SELECT comercio_id FROM saldos_comercio WHERE vencido <= 0 AND distribuidora_id = (SELECT distribuidora_id FROM usuarios WHERE email = $1) LIMIT 1', ['admin@marquez.test']);
      expect((await pedirMensaje(redactor(), admin, { comercioId: rows[0].comercio_id, motivo: 'cobranza' })).status).toBe(400);
      expect((await pedirMensaje(redactor(), admin, { comercioId: 99999999, motivo: 'reactivacion' })).status).toBe(404);
      expect((await pedirMensaje(redactor(), admin, { comercioId: 'x', motivo: 'cobranza' })).status).toBe(400);
      expect((await pedirMensaje(redactor(), admin, { comercioId: 1, motivo: 'otro' })).status).toBe(400);
    });

    it('sin asistente activado no hay mensajes, y quien no ve reportes no los puede pedir', async () => {
      expect((await pedirMensaje(redactor(), deposito, { comercioId: 1, motivo: 'cobranza' })).status).toBe(403);
      const res = await request(e.app).post('/api/asistente/mensaje').set(conToken(admin.token)).send({ comercioId: 1, motivo: 'reactivacion' });
      expect(res.status).toBe(409);
    });

    it('si el modelo devuelve algo que no sirve, avisa con un error claro', async () => {
      const mal = new ClienteDePrueba(() => usa('redactar_mensaje', { mensaje: 'x' }));
      const resumen = await request(e.app).get('/api/asistente/resumen-del-dia').set(conToken(admin.token));
      const inactivo = resumen.body.prioridades.find((p: { accion: { motivo?: string } | null }) => p.accion?.motivo === 'reactivacion');
      expect(inactivo).toBeDefined();
      const res = await pedirMensaje(mal, admin, { comercioId: inactivo.accion.comercioId, motivo: 'reactivacion' });
      expect(res.status).toBe(502);
    });
  });
});
