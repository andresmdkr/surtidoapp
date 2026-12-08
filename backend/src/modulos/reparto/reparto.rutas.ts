import { Router } from 'express';
import { requiereAlgunPermiso, requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaFechaDeReparto, esquemaIniciarReparto, esquemaPedidosDelRecorrido, esquemaQuitarDelRecorrido, esquemaSalida, esquemaUbicarSalida } from './reparto.esquemas.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import type { ServicioReparto } from './reparto.servicio.js';

/** Reparto del día: recorrido, orden y avisos. Lo usan el repartidor y el administrador. */
export function crearRutasReparto(servicio: ServicioReparto, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  router.get('/dia', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.dia(usuarioDe(req), esquemaFechaDeReparto.parse(req.query).fecha));
  });

  // Quién está repartiendo, cuánto lleva y qué pedidos tiene: lo consulta quien coordina (cualquiera que vea todos los pedidos).
  router.get('/seguimiento', requierePermiso('pedidos:ver_todos'), async (req, res) => {
    res.json(await servicio.seguimiento(usuarioDe(req), esquemaFechaDeReparto.parse(req.query).fecha));
  });

  // En qué punto del recorrido está un pedido: lo consulta el comercio dueño del pedido o el personal.
  router.get('/pedido/:id', requiereAlgunPermiso('pedidos:ver_propios', 'pedidos:ver_todos'), async (req, res) => {
    res.json(await servicio.deUnPedido(usuarioDe(req), esquemaParametroId.parse(req.params).id));
  });

  router.post('/iniciar', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.iniciar(usuarioDe(req), esquemaIniciarReparto.parse(req.body).pedidoIds, req.ip ?? null));
  });

  router.post('/pausar', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.pausar(usuarioDe(req), esquemaPedidosDelRecorrido.parse(req.body).pedidoIds, req.ip ?? null));
  });

  router.put('/orden', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.ordenar(usuarioDe(req), esquemaPedidosDelRecorrido.parse(req.body).pedidoIds, req.ip ?? null));
  });

  router.post('/quitar', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.quitar(usuarioDe(req), esquemaQuitarDelRecorrido.parse(req.body).pedidoId, req.ip ?? null));
  });

  router.post('/terminar', requierePermiso('pedidos:entregar'), async (req, res) => {
    res.json(await servicio.terminar(usuarioDe(req), esquemaPedidosDelRecorrido.parse(req.body).pedidoIds, req.ip ?? null));
  });

  // Punto de salida (el depósito): lo fija quien administra la distribuidora.
  router.put('/salida', requierePermiso('comercios:gestionar'), async (req, res) => {
    const d = esquemaSalida.parse(req.body);
    res.json(await servicio.fijarSalida(usuarioDe(req), d.latitud, d.longitud, req.ip ?? null));
  });

  router.post('/salida/ubicar', requierePermiso('comercios:gestionar'), async (req, res) => {
    res.json(await servicio.ubicarSalida(usuarioDe(req), req.ip ?? null, esquemaUbicarSalida.parse(req.body ?? {}).direccion));
  });

  return router;
}
