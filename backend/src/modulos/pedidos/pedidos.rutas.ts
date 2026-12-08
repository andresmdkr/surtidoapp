import { Router } from 'express';
import { requiereAlgunPermiso, requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaCancelarPedido, esquemaComercioARepetir, esquemaCrearPedido, esquemaFiltrosPedidos } from './pedidos.esquemas.js';
import { esquemaConfirmarPedido, esquemaEditarPedido, esquemaProblemaDeDeposito } from './gestion.esquemas.js';
import type { ServicioFacturacion } from '../facturacion/facturacion.servicio.js';
import type { ServicioGestionPedidos } from './gestion.servicio.js';
import type { ServicioPedidos } from './pedidos.servicio.js';

export function crearRutasPedidos(servicio: ServicioPedidos, gestion: ServicioGestionPedidos, facturacion: ServicioFacturacion, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  // Ver pedidos: el comercio (solo los suyos), el preventista (los de su cartera) o el resto del personal (todos).
  const ver = requiereAlgunPermiso('pedidos:ver_propios', 'pedidos:ver_cartera', 'pedidos:ver_todos');

  router.get('/', ver, async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaFiltrosPedidos.parse(req.query)));
  });

  router.post('/', requierePermiso('pedidos:crear'), async (req, res) => {
    const { pedido, creado } = await servicio.crear(usuarioDe(req), esquemaCrearPedido.parse(req.body), req.ip ?? null);
    // 201 si se creó; 200 si fue un reintento de un envío que ya se había procesado.
    res.status(creado ? 201 : 200).json(pedido);
  });

  // Antes de "/:id" para que "ultimo" no se confunda con un id.
  // El comercio repite el suyo; el personal (preventista, vendedor) indica de qué comercio con ?comercioId=.
  router.get('/ultimo/repetir', requierePermiso('pedidos:crear'), async (req, res) => {
    const { comercioId } = esquemaComercioARepetir.parse(req.query);
    res.json(await servicio.paraRepetir(usuarioDe(req), undefined, comercioId));
  });

  router.get('/contadores', requierePermiso('pedidos:ver_todos'), async (req, res) => {
    res.json(await gestion.contadores(usuarioDe(req)));
  });

  router.get('/:id', ver, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.obtener(usuarioDe(req), id));
  });

  router.get('/:id/repetir', requierePermiso('pedidos:crear'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.paraRepetir(usuarioDe(req), id));
  });

  router.post('/:id/cancelar', requiereAlgunPermiso('pedidos:crear', 'pedidos:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const { motivo, codigo } = esquemaCancelarPedido.parse(req.body ?? {});
    res.json(await servicio.cancelar(usuarioDe(req), id, { motivo: motivo ?? null, codigo: codigo ?? null }, req.ip ?? null));
  });

  // Gestión de la distribuidora.
  router.post('/:id/confirmar', requiereAlgunPermiso('pedidos:confirmar', 'pedidos:gestionar', 'pedidos:autorizar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await gestion.confirmar(usuarioDe(req), id, esquemaConfirmarPedido.parse(req.body ?? {}), req.ip ?? null));
  });

  router.post('/:id/preparar', requierePermiso('pedidos:preparar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await gestion.preparar(usuarioDe(req), id, req.ip ?? null));
  });

  // El depósito cuenta la mercadería y avisa que no alcanza: ajusta el stock y devuelve el pedido a revisión.
  router.post('/:id/problema', requierePermiso('pedidos:preparar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await gestion.avisarProblema(usuarioDe(req), id, esquemaProblemaDeDeposito.parse(req.body ?? {}), req.ip ?? null));
  });

  router.post('/:id/entregar', requierePermiso('pedidos:entregar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await gestion.entregar(usuarioDe(req), id, req.ip ?? null));
  });

  router.post('/:id/facturar', requierePermiso('facturas:emitir'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.status(201).json(await facturacion.facturar(usuarioDe(req), id, req.ip ?? null));
  });

  router.patch('/:id', requierePermiso('pedidos:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await gestion.editar(usuarioDe(req), id, esquemaEditarPedido.parse(req.body), req.ip ?? null));
  });

  return router;
}
