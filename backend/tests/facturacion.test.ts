import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EmisorSimulado } from '../src/modulos/facturacion/arca/emisor-simulado.js';
import { ErrorArca, type ComprobanteConsultado, type EmisorArca, type ResultadoCae, type SolicitudCae } from '../src/modulos/facturacion/arca/tipos.js';
import type { FabricaEmisor } from '../src/modulos/facturacion/arca/fabrica.js';
import { armarCuit } from '../src/dominio/cuit.js';
import { hoyArgentina } from '../src/dominio/fechas.js';
import { conToken, crearEntorno, insertarUsuario, iniciarSesion, type Entorno, type SesionDePrueba } from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let vendedor: SesionDePrueba;
let n = 0;

const api = {
  get: (s: SesionDePrueba, ruta: string, app = e.app) => request(app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object = {}, app = e.app) => request(app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};
const distribuidoraId = async (): Promise<number> => Number((await e.pool.query('SELECT MIN(id) AS id FROM distribuidoras')).rows[0].id);

const CONFIG = { razonSocial: 'Distribuidora Marquez S.R.L.', cuit: '30-71234567-1', condicionIva: 'responsable_inscripto', domicilio: 'Av. Siempre Viva 123, San Juan', puntoVenta: 3, ambienteArca: 'homologacion' };

let documento = 70_000_000;
/** CUIT válido y distinto en cada llamada (el CUIT es único por distribuidora). */
function cuitUnico(): string {
  for (;;) {
    const c = armarCuit('30', ++documento);
    if (c) return c;
  }
}

async function nuevoComercio(condicion: string, cuitPedido: string | null) {
  const cuit = cuitPedido === 'AUTO' ? cuitUnico() : cuitPedido;
  const { rows } = await e.pool.query('INSERT INTO comercios (distribuidora_id, nombre, razon_social, cuit, condicion_iva, direccion, limite_credito) VALUES ($1, $2, $3, $4, $5, $6, NULL) RETURNING id', [await distribuidoraId(), `Comercio de facturas ${++n}`, `Razón social ${n} S.A.`, cuit, condicion, 'Calle 1'] );
  const email = `facturas${n}@example.com`;
  await insertarUsuario(e.pool, { email, rol: 'comercio', comercioId: rows[0].id });
  return { id: rows[0].id as number, sesion: await iniciarSesion(e.app, email) };
}

/** Un pedido entregado con productos a distintas alícuotas. */
async function pedidoEntregado(c: { id: number; sesion: SesionDePrueba }, alicuotas: number[] = [21]): Promise<number> {
  const lineas = [];
  for (const a of alicuotas) {
    const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, 1210, $3, 100) RETURNING id', [await distribuidoraId(), `Producto facturable ${++n}`, a]);
    lineas.push({ productoId: rows[0].id, cantidad: 2 });
  }
  const id = (await api.post(c.sesion, '/api/pedidos', { lineas })).body.id as number;
  expect((await api.post(admin, `/api/pedidos/${id}/confirmar`)).body.confirmado).toBe(true);
  await api.post(admin, `/api/pedidos/${id}/preparar`);
  expect((await api.post(admin, `/api/pedidos/${id}/entregar`)).status).toBe(200);
  return id;
}

/** Emisor controlado por la prueba. */
class EmisorDePrueba implements EmisorArca {
  readonly modo = 'real' as const;
  readonly ambiente = 'homologacion' as const;
  ultimo = 0;
  puntos: number[] = [1];
  async puntosDeVenta(): Promise<number[]> {
    return this.puntos;
  }
  solicitudes: SolicitudCae[] = [];
  respuesta: (s: SolicitudCae) => ResultadoCae | Error = (s) => ({ aprobado: true, cae: `7000000000${String(s.numero).padStart(4, '0')}`, vencimientoCae: '2026-10-20', mensajes: [] });
  existente: ComprobanteConsultado | null = null;
  async estado() {
    return { modo: 'real' as const, ambiente: this.ambiente, servidores: { app: 'OK', db: 'OK', auth: 'OK' } };
  }
  async ultimoAutorizado() {
    return this.ultimo;
  }
  async solicitarCae(s: SolicitudCae) {
    this.solicitudes.push(s);
    const r = this.respuesta(s);
    if (r instanceof Error) throw r;
    if (r.aprobado) this.ultimo = s.numero;
    return r;
  }
  async consultar() {
    return this.existente;
  }
}

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
  vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('configuración', () => {
  it('sin los datos del emisor no se puede facturar y se dice qué falta', async () => {
    await e.pool.query('UPDATE distribuidoras SET cuit = NULL, domicilio = NULL, punto_venta = NULL, razon_social = NULL, condicion_iva = NULL');
    const estado = await api.get(admin, '/api/facturacion/estado');
    expect(estado.body.faltantes).toEqual(['CUIT', 'razón social', 'condición frente al IVA', 'domicilio', 'punto de venta']);
    expect(estado.body.arca).toMatchObject({ modo: 'simulado', ambiente: 'simulado' });
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const pedido = await pedidoEntregado(c);
    const res = await api.post(admin, `/api/pedidos/${pedido}/facturar`);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('FACTURACION_NO_CONFIGURADA');
  });

  it('el administrador completa los datos (validados); el vendedor los ve pero no los cambia', async () => {
    expect((await api.patch(vendedor, '/api/facturacion/configuracion', CONFIG)).status).toBe(403);
    expect((await api.patch(admin, '/api/facturacion/configuracion', { cuit: '20-11111111-1' })).status).toBe(400); // dígito verificador
    expect((await api.patch(admin, '/api/facturacion/configuracion', { puntoVenta: 0 })).status).toBe(400);
    expect((await api.patch(admin, '/api/facturacion/configuracion', { condicionIva: 'consumidor_final' })).status).toBe(400);
    expect((await api.patch(admin, '/api/facturacion/configuracion', {})).status).toBe(400);
    const res = await api.patch(admin, '/api/facturacion/configuracion', { ...CONFIG, cuit: '30712345671' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ cuit: '30-71234567-1', puntoVenta: 3, condicionIva: 'responsable_inscripto' });
    expect((await api.get(vendedor, '/api/facturacion/estado')).body.faltantes).toEqual([]);
  });
});

describe('emitir facturas (emisor simulado)', () => {
  it('factura A para un responsable inscripto: discrimina IVA por alícuota y numera correlativamente', async () => {
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p1 = await pedidoEntregado(c, [21, 10.5]);
    const p2 = await pedidoEntregado(c);
    const a = await api.post(admin, `/api/pedidos/${p1}/facturar`);
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ tipo: 'A', estado: 'emitida', ambiente: 'simulado', puntoVenta: 3, numero: 1, numeroCompleto: '0003-00000001', importeTotal: '4840.00', pedidoId: p1 });
    expect(a.body.cae).toMatch(/^\d{14}$/);
    expect(Number(a.body.importeNeto) + Number(a.body.importeIva)).toBe(4840);
    expect(a.body.fechaEmision).toBe(hoyArgentina(new Date()));
    const ivas = (await e.pool.query('SELECT alicuota::float, base_imponible, importe FROM factura_iva WHERE factura_id = $1 ORDER BY alicuota', [a.body.id])).rows;
    expect(ivas.map((i) => i.alicuota)).toEqual([10.5, 21]);
    expect(ivas.reduce((s, i) => s + Number(i.importe), 0)).toBeCloseTo(Number(a.body.importeIva), 2);
    const b = await api.post(admin, `/api/pedidos/${p2}/facturar`);
    expect(b.body.numero).toBe(2);
  });

  it('factura B para consumidor final y C si el emisor es monotributista (sin discriminar IVA)', async () => {
    const consumidor = await nuevoComercio('consumidor_final', null);
    const pB = await pedidoEntregado(consumidor);
    const b = await api.post(admin, `/api/pedidos/${pB}/facturar`);
    expect(b.body).toMatchObject({ tipo: 'B', numero: 1, importeTotal: '2420.00' });

    await api.patch(admin, '/api/facturacion/configuracion', { condicionIva: 'monotributo' });
    const pC = await pedidoEntregado(consumidor);
    const c = await api.post(admin, `/api/pedidos/${pC}/facturar`);
    expect(c.body).toMatchObject({ tipo: 'C', importeNeto: '2420.00', importeIva: '0.00' });
    expect((await e.pool.query('SELECT 1 FROM factura_iva WHERE factura_id = $1', [c.body.id])).rows).toHaveLength(0);
    await api.patch(admin, '/api/facturacion/configuracion', { condicionIva: 'responsable_inscripto' });
  });

  it('valida: pedido entregado, receptor con CUIT para la A, permisos y que no se facture dos veces', async () => {
    const sinCuit = await nuevoComercio('responsable_inscripto', null);
    const pSinCuit = await pedidoEntregado(sinCuit);
    const r = await api.post(admin, `/api/pedidos/${pSinCuit}/facturar`);
    expect(r.body.error.codigo).toBe('RECEPTOR_SIN_CUIT');

    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const { rows } = await e.pool.query('INSERT INTO productos (distribuidora_id, nombre, precio, alicuota_iva, stock) VALUES ($1, $2, 100, 21, 10) RETURNING id', [await distribuidoraId(), `Prod ${++n}`]);
    const pendiente = (await api.post(c.sesion, '/api/pedidos', { lineas: [{ productoId: rows[0].id, cantidad: 1 }] })).body.id;
    expect((await api.post(admin, `/api/pedidos/${pendiente}/facturar`)).body.error.codigo).toBe('PEDIDO_NO_ENTREGADO');

    const p = await pedidoEntregado(c);
    expect((await api.post(vendedor, `/api/pedidos/${p}/facturar`)).status).toBe(403);
    expect((await api.post(c.sesion, `/api/pedidos/${p}/facturar`)).status).toBe(403);
    expect((await api.post(admin, `/api/pedidos/${p}/facturar`)).status).toBe(201);
    const otra = await api.post(admin, `/api/pedidos/${p}/facturar`);
    expect(otra.status).toBe(409);
    expect(otra.body.error.codigo).toBe('FACTURA_YA_EMITIDA');
    expect((await api.post(admin, '/api/pedidos/999999/facturar')).status).toBe(404);
  });

  it('dos pedidos a la vez reciben números distintos y correlativos; el mismo pedido dos veces, una sola factura', async () => {
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const ids = [await pedidoEntregado(c), await pedidoEntregado(c), await pedidoEntregado(c)];
    const antes = Number((await e.pool.query("SELECT COALESCE(MAX(numero),0) AS n FROM facturas WHERE tipo = 'A' AND ambiente = 'simulado'")).rows[0].n);
    const respuestas = await Promise.all(ids.map((id) => api.post(admin, `/api/pedidos/${id}/facturar`)));
    expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(respuestas.map((r) => r.body.numero).sort()).toEqual([antes + 1, antes + 2, antes + 3]);

    const p = await pedidoEntregado(c);
    const dobles = await Promise.all([api.post(admin, `/api/pedidos/${p}/facturar`), api.post(admin, `/api/pedidos/${p}/facturar`)]);
    expect(dobles.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

describe('consultas y PDF', () => {
  it('lista, filtra y descarga el PDF; el comercio ve solo sus facturas emitidas', async () => {
    const mio = await nuevoComercio('responsable_inscripto', 'AUTO');
    const otro = await nuevoComercio('responsable_inscripto', 'AUTO');
    const pMio = await pedidoEntregado(mio);
    const pOtro = await pedidoEntregado(otro);
    const fMio = (await api.post(admin, `/api/pedidos/${pMio}/facturar`)).body;
    const fOtro = (await api.post(admin, `/api/pedidos/${pOtro}/facturar`)).body;

    const todas = await api.get(vendedor, `/api/facturas?comercioId=${mio.id}`);
    expect(todas.body.datos.map((f: { id: number }) => f.id)).toEqual([fMio.id]);
    expect((await api.get(vendedor, `/api/facturas?buscar=${encodeURIComponent(`Comercio de facturas`)}&limite=100`)).body.total).toBeGreaterThanOrEqual(2);

    const propias = await api.get(mio.sesion, '/api/facturas');
    expect(propias.body.datos.map((f: { id: number }) => f.id)).toEqual([fMio.id]);
    expect((await api.get(mio.sesion, `/api/facturas/${fOtro.id}`)).status).toBe(404);
    expect((await api.get(mio.sesion, `/api/facturas/${fOtro.id}/pdf`)).status).toBe(404);
    expect((await request(e.app).get(`/api/facturas/${fMio.id}`)).status).toBe(401);

    const pdf = await api.get(mio.sesion, `/api/facturas/${fMio.id}/pdf`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['cache-control']).toContain('no-store');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.body as Buffer).length).toBeGreaterThan(5000);
  });

  it('lista los pedidos entregados pendientes de facturar', async () => {
    const c = await nuevoComercio('consumidor_final', null);
    const p = await pedidoEntregado(c);
    const antes = await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`);
    expect(antes.body.datos.map((x: { pedidoId: number }) => x.pedidoId)).toContain(p);
    await api.post(admin, `/api/pedidos/${p}/facturar`);
    const despues = await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`);
    expect(despues.body.datos.map((x: { pedidoId: number }) => x.pedidoId)).not.toContain(p);
    expect((await api.get(c.sesion, '/api/facturacion/pendientes')).status).toBe(403);
  });

  it('informa el tipo de factura que se va a emitir según la condición de la distribuidora y del comercio', async () => {
    const tipos: [string, string | null][] = [['responsable_inscripto', 'A'], ['monotributo', 'A'], ['consumidor_final', 'B'], ['exento', 'B']];
    for (const [condicion, esperado] of tipos) {
      const c = await nuevoComercio(condicion, condicion === 'consumidor_final' ? null : 'AUTO');
      const p = await pedidoEntregado(c);
      const fila = (await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`)).body.datos[0];
      expect(fila.comercio.condicionIva, condicion).toBe(condicion);
      expect(fila.tipoPrevisto, condicion).toBe(esperado);
    }
    // Un monotributista siempre emite C, sin importar el comercio.
    await e.pool.query("UPDATE distribuidoras SET condicion_iva = 'monotributo' WHERE id = $1", [await distribuidoraId()]);
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    expect((await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`)).body.datos[0].tipoPrevisto).toBe('C');
    await e.pool.query("UPDATE distribuidoras SET condicion_iva = 'responsable_inscripto' WHERE id = $1", [await distribuidoraId()]);
  });

  it('avisa al comercio (app y email) y deja auditoría', async () => {
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    e.avisos.length = 0;
    const f = (await api.post(admin, `/api/pedidos/${p}/facturar`)).body;
    await e.notificaciones.esperarEnvios();
    expect((await api.get(c.sesion, '/api/notificaciones')).body.datos.some((x: { tipo: string; titulo: string }) => x.tipo === 'factura_emitida' && x.titulo.includes(f.numeroCompleto))).toBe(true);
    expect(e.avisos.some((a) => a.aviso.titulo.startsWith('Emitimos tu factura A'))).toBe(true);
    expect((await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'factura' AND entidad_id = $1", [f.id])).rows).toEqual([{ accion: 'factura.emitir' }]);
  });
});

describe('cuando ARCA falla', () => {
  const crearConEmisor = (emisor: EmisorArca): ReturnType<Entorno['crearApp']> => e.crearApp({ fabricaEmisor: (() => emisor) as FabricaEmisor });

  it('un rechazo queda registrado con el motivo y se puede reintentar sin duplicar', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimo = 40;
    emisor.respuesta = () => ({ aprobado: false, cae: null, vencimientoCae: null, mensajes: ['10015: DocNro invalido'] });
    const app = crearConEmisor(emisor);
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const rechazo = await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app);
    expect(rechazo.status).toBe(422);
    expect(rechazo.body.error.codigo).toBe('ARCA_RECHAZO');
    expect(rechazo.body.error.mensaje).toContain('DocNro invalido');
    const fila = (await e.pool.query("SELECT estado, error_detalle, numero FROM facturas WHERE pedido_id = $1", [p])).rows;
    expect(fila).toEqual([{ estado: 'error', error_detalle: expect.stringContaining('DocNro invalido'), numero: null }]);
    expect((await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`)).body.datos[0].errorDetalle).toContain('DocNro invalido');
    expect((await api.get(c.sesion, '/api/facturas')).body.datos.some((f: { pedidoId: number }) => f.pedidoId === p)).toBe(false); // el comercio no ve errores

    emisor.respuesta = () => ({ aprobado: true, cae: '70111111111111', vencimientoCae: '2026-10-20', mensajes: [] });
    const ok = await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ estado: 'emitida', numero: 41, ambiente: 'homologacion', cae: '70111111111111' });
    expect((await e.pool.query('SELECT 1 FROM facturas WHERE pedido_id = $1', [p])).rows).toHaveLength(1);
  });

  it('si se corta la comunicación pero ARCA sí registró el comprobante, se recupera su CAE', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimo = 70;
    emisor.respuesta = () => new ErrorArca('SIN_CONEXION', 'timeout', true);
    emisor.existente = { cae: '70222222222222', vencimientoCae: '2026-10-21', fecha: hoyArgentina(new Date()), total: '2420.00' };
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const ok = await api.post(admin, `/api/pedidos/${p}/facturar`, {}, crearConEmisor(emisor));
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ estado: 'emitida', numero: 71, cae: '70222222222222' });
  });

  it('si se corta y no se puede confirmar, queda en error con el número intentado y se reintenta después', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimo = 90;
    emisor.respuesta = () => new ErrorArca('SIN_CONEXION', 'No se pudo conectar con ARCA', true);
    const app = crearConEmisor(emisor);
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const falla = await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app);
    expect(falla.status).toBe(502);
    expect(falla.body.error.codigo).toBe('ARCA_NO_DISPONIBLE');
    expect((await e.pool.query('SELECT error_detalle FROM facturas WHERE pedido_id = $1', [p])).rows[0].error_detalle).toContain('número intentado: 91');
    emisor.respuesta = () => ({ aprobado: true, cae: '70333333333333', vencimientoCae: '2026-10-22', mensajes: [] });
    expect((await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app)).body.numero).toBe(91);
  });

  it('un token de ARCA ya entregado se informa claramente y no deja una factura a medias', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimoAutorizado = async () => {
      throw new ErrorArca('TOKEN_EXISTENTE', 'ARCA ya entregó un token vigente');
    };
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const r = await api.post(admin, `/api/pedidos/${p}/facturar`, {}, crearConEmisor(emisor));
    expect(r.status).toBe(502);
    expect(r.body.error.mensaje).toContain('token vigente');
    expect((await e.pool.query('SELECT estado FROM facturas WHERE pedido_id = $1', [p])).rows).toEqual([{ estado: 'error' }]);
  });

  it('el emisor simulado y el real no comparten numeración', async () => {
    const simulado = new EmisorSimulado(e.pool, await distribuidoraId(), () => hoyArgentina(new Date()));
    const real = (await e.pool.query("SELECT COALESCE(MAX(numero), 0) AS n FROM facturas WHERE ambiente = 'homologacion' AND tipo = 'A'")).rows[0].n;
    expect(await simulado.ultimoAutorizado(3, 1)).not.toBe(Number(real) + 1000);
  });
});

describe('anular una factura (nota de crédito)', () => {
  const anular = (s: SesionDePrueba, id: number, cuerpo: object = { motivo: 'Datos del cliente mal cargados' }, app = e.app) => api.post(s, `/api/facturas/${id}/anular`, cuerpo, app);

  it('emite la nota de crédito asociada, deja la factura anulada, el pedido otra vez pendiente y avisa al comercio', async () => {
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c, [21, 10.5]);
    const factura = (await api.post(admin, `/api/pedidos/${p}/facturar`)).body;
    e.avisos.length = 0;

    const res = await anular(admin, factura.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: factura.id, estado: 'anulada', motivoAnulacion: 'Datos del cliente mal cargados', esNotaCredito: false });
    expect(res.body.notaCredito).toMatchObject({ numeroCompleto: expect.stringMatching(/^0003-\d{8}$/) });
    expect(res.body.anuladaEn).toEqual(expect.any(String));

    // La nota de crédito: mismo tipo, mismo importe, asociada a la factura, con su propia numeración y su CAE.
    const nota = (await e.pool.query('SELECT * FROM facturas WHERE factura_asociada_id = $1', [factura.id])).rows[0];
    expect(nota).toMatchObject({ tipo: 'A', es_nota_credito: true, estado: 'emitida', pedido_id: p, importe_total: factura.importeTotal, importe_neto: factura.importeNeto, importe_iva: factura.importeIva });
    expect(nota.cae).toMatch(/^\d{14}$/);
    expect((await e.pool.query('SELECT alicuota::float FROM factura_iva WHERE factura_id = $1 ORDER BY alicuota', [nota.id])).rows.map((r) => r.alicuota)).toEqual([10.5, 21]);

    // El pedido vuelve a la lista de pendientes y se puede facturar de nuevo (con otra numeración).
    expect((await api.get(admin, `/api/facturacion/pendientes?buscar=${p}`)).body.datos).toHaveLength(1);
    const nueva = await api.post(admin, `/api/pedidos/${p}/facturar`);
    expect(nueva.status).toBe(201);
    expect(nueva.body.numero).toBe(factura.numero + 1);
    expect(nueva.body.id).not.toBe(factura.id);

    // La cuenta corriente no se toca: la deuda es del pedido, no de la factura.
    expect((await e.pool.query("SELECT 1 FROM movimientos_cuenta WHERE origen = 'nota_credito' AND pedido_id = $1", [p])).rows).toHaveLength(0);

    // El comercio recibe el aviso (app y email) y ve la factura anulada con su nota de crédito.
    await e.notificaciones.esperarEnvios();
    expect((await api.get(c.sesion, '/api/notificaciones')).body.datos.some((x: { tipo: string; titulo: string }) => x.tipo === 'factura_anulada' && x.titulo.includes(factura.numeroCompleto))).toBe(true);
    expect(e.avisos.some((a) => a.aviso.titulo.startsWith('Anulamos tu factura A'))).toBe(true);
    const lista = (await api.get(c.sesion, '/api/facturas')).body.datos as { id: number; estado: string; notaCredito: { id: number } | null }[];
    const suya = lista.find((x) => x.id === factura.id)!;
    expect(suya.estado).toBe('anulada');
    expect(suya.notaCredito).not.toBeNull();
    // El PDF de la factura (con el sello) y el de la nota de crédito se descargan.
    expect((await api.get(c.sesion, `/api/facturas/${factura.id}/pdf`)).headers['content-type']).toBe('application/pdf');
    const pdfNota = await api.get(c.sesion, `/api/facturas/${suya.notaCredito!.id}/pdf`);
    expect(pdfNota.status).toBe(200);
    expect(pdfNota.headers['content-disposition']).toContain('nota-de-credito-A-');
    expect((await api.get(admin, `/api/facturas/${suya.notaCredito!.id}`)).body).toMatchObject({ esNotaCredito: true, facturaAsociada: { id: factura.id, tipo: 'A' } });

    expect((await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'factura' AND entidad_id = $1 ORDER BY id", [factura.id])).rows.map((r) => r.accion)).toEqual(['factura.emitir', 'factura.anular']);
  });

  it('manda a ARCA el comprobante asociado, con el código de nota de crédito de cada tipo', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimo = 400;
    const app = e.crearApp({ fabricaEmisor: (() => emisor) as FabricaEmisor });
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const factura = (await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app)).body;
    const res = await anular(admin, factura.id, undefined, app);
    expect(res.status).toBe(200);
    const nota = emisor.solicitudes.at(-1)!;
    expect(nota).toMatchObject({ tipoComprobante: 3, puntoVenta: 3, tipoDocReceptor: 80, total: factura.importeTotal, comprobanteAsociado: { tipoComprobante: 1, puntoVenta: 3, numero: factura.numero } });
    expect(nota.comprobanteAsociado!.cuit).toBe('30712345671');
    expect(nota.alicuotas.length).toBeGreaterThan(0);
  });

  it('valida: solo facturas emitidas, una sola vez, con motivo, con permiso y de la propia distribuidora; el comercio no anula', async () => {
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const factura = (await api.post(admin, `/api/pedidos/${p}/facturar`)).body;
    expect((await anular(admin, factura.id, {})).status).toBe(400); // sin motivo
    expect((await anular(admin, factura.id, { motivo: 'ab' })).status).toBe(400);
    expect((await anular(vendedor, factura.id)).status).toBe(403);
    expect((await anular(c.sesion, factura.id)).status).toBe(403);
    expect((await anular(admin, 999999)).status).toBe(404);
    expect((await anular(admin, factura.id)).status).toBe(200);
    const otra = await anular(admin, factura.id);
    expect(otra.status).toBe(409);
    expect(otra.body.error.codigo).toBe('FACTURA_YA_ANULADA');
    // Una nota de crédito no se anula.
    const nota = (await e.pool.query('SELECT id FROM facturas WHERE factura_asociada_id = $1', [factura.id])).rows[0];
    expect((await anular(admin, nota.id)).body.error.codigo).toBe('FACTURA_NO_ANULABLE');
  });

  it('si ARCA rechaza la nota, la factura sigue vigente y se puede reintentar sin duplicar la nota', async () => {
    const emisor = new EmisorDePrueba();
    emisor.ultimo = 800;
    const app = e.crearApp({ fabricaEmisor: (() => emisor) as FabricaEmisor });
    const c = await nuevoComercio('responsable_inscripto', 'AUTO');
    const p = await pedidoEntregado(c);
    const factura = (await api.post(admin, `/api/pedidos/${p}/facturar`, {}, app)).body;
    emisor.respuesta = () => ({ aprobado: false, cae: null, vencimientoCae: null, mensajes: ['10016: comprobante asociado invalido'] });
    const rechazo = await anular(admin, factura.id, undefined, app);
    expect(rechazo.status).toBe(422);
    expect(rechazo.body.error.mensaje).toContain('comprobante asociado invalido');
    expect((await api.get(admin, `/api/facturas/${factura.id}`)).body.estado).toBe('emitida');
    expect((await e.pool.query('SELECT estado FROM facturas WHERE factura_asociada_id = $1', [factura.id])).rows).toEqual([{ estado: 'error' }]);

    emisor.respuesta = (s) => ({ aprobado: true, cae: `7100000000${String(s.numero).padStart(4, '0')}`, vencimientoCae: '2026-10-20', mensajes: [] });
    expect((await anular(admin, factura.id, undefined, app)).status).toBe(200);
    expect((await e.pool.query('SELECT estado FROM facturas WHERE factura_asociada_id = $1', [factura.id])).rows).toEqual([{ estado: 'emitida' }]);
  });
});

describe('delegación del servicio en ARCA', () => {
  const crearConEmisor = (emisor: EmisorArca): ReturnType<Entorno['crearApp']> => e.crearApp({ fabricaEmisor: (() => emisor) as FabricaEmisor });

  it('en modo simulado no hay nada que delegar', async () => {
    await api.patch(admin, '/api/facturacion/configuracion', CONFIG);
    const estado = (await api.get(admin, '/api/facturacion/estado')).body;
    expect(estado.delegacion).toMatchObject({ modo: 'simulado', proveedor: null, verificadaEn: null });
    const res = await api.post(admin, '/api/facturacion/verificar-delegacion');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, modo: 'simulado', puntosDeVenta: [3] });
  });

  it('con ARCA real: si el punto de venta está habilitado, la delegación queda verificada', async () => {
    const emisor = new EmisorDePrueba();
    emisor.puntos = [1, 3];
    const res = await api.post(admin, '/api/facturacion/verificar-delegacion', {}, crearConEmisor(emisor));
    expect(res.body).toMatchObject({ ok: true, modo: 'real', puntosDeVenta: [1, 3] });
    const estado = (await api.get(admin, '/api/facturacion/estado', crearConEmisor(emisor))).body;
    expect(estado.delegacion.verificadaEn).not.toBeNull();
  });

  it('si ARCA rechaza (no delegó) o el punto de venta no está habilitado, no se da por verificada', async () => {
    const emisor = new EmisorDePrueba();
    emisor.puntosDeVenta = async () => {
      throw new ErrorArca('AUTENTICACION', 'ValidacionDeToken: No aparecio CUIT en lista de relaciones.');
    };
    const rechazo = await api.post(admin, '/api/facturacion/verificar-delegacion', {}, crearConEmisor(emisor));
    expect(rechazo.body.ok).toBe(false);
    expect(rechazo.body.mensaje).toContain('delegado');
    expect((await e.pool.query('SELECT arca_delegacion_verificada_en AS v FROM distribuidoras WHERE id = $1', [await distribuidoraId()])).rows[0].v).toBeNull();

    const otro = new EmisorDePrueba();
    otro.puntos = [9];
    const sinPunto = await api.post(admin, '/api/facturacion/verificar-delegacion', {}, crearConEmisor(otro));
    expect(sinPunto.body).toMatchObject({ ok: false, puntosDeVenta: [9] });
    expect(sinPunto.body.mensaje).toContain('9');
  });

  it('solo quien puede configurar la facturación puede verificar', async () => {
    expect((await api.post(vendedor, '/api/facturacion/verificar-delegacion')).status).toBe(403);
  });
});
