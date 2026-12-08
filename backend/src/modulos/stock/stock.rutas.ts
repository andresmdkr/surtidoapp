import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaFiltrosExistencias, esquemaFiltrosMovimientos, esquemaLoteMovimientos, esquemaMovimiento } from './stock.esquemas.js';
import type { ServicioStock } from './stock.servicio.js';

export function crearRutasStock(servicio: ServicioStock, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('stock:gestionar'));

  router.get('/alertas', async (req, res) => {
    res.json(await servicio.alertas(usuarioDe(req)));
  });

  // Cuánto hay de cada producto (con buscador), a qué ritmo se vende y cuáles rotan poco.
  router.get('/existencias', async (req, res) => {
    res.json(await servicio.existencias(usuarioDe(req), esquemaFiltrosExistencias.parse(req.query)));
  });

  router.get('/movimientos', async (req, res) => {
    res.json(await servicio.listarMovimientos(usuarioDe(req), esquemaFiltrosMovimientos.parse(req.query)));
  });

  router.post('/movimientos', async (req, res) => {
    const resultado = await servicio.registrar(usuarioDe(req), esquemaMovimiento.parse(req.body), req.ip ?? null);
    res.status(201).json(resultado);
  });

  // Varios productos en un solo movimiento (ingreso de un camión, devolución con varios ítems, inventario).
  router.post('/movimientos/lote', async (req, res) => {
    res.status(201).json(await servicio.registrarLote(usuarioDe(req), esquemaLoteMovimientos.parse(req.body), req.ip ?? null));
  });

  return router;
}
