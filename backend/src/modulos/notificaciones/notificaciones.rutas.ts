import { Router } from 'express';
import { type Autenticacion, usuarioDe } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaBajaPush, esquemaFiltrosNotificaciones, esquemaPruebaPush, esquemaSuscripcionPush } from './notificaciones.esquemas.js';
import type { ServicioBandejaNotificaciones } from './notificaciones.servicio.js';

/** Cada usuario ve y gestiona solo sus propias notificaciones. */
export function crearRutasNotificaciones(servicio: ServicioBandejaNotificaciones, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  router.get('/', async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaFiltrosNotificaciones.parse(req.query)));
  });

  router.get('/contador', async (req, res) => {
    res.json({ noLeidas: await servicio.contar(usuarioDe(req)) });
  });

  router.post('/leer-todas', async (req, res) => {
    res.json({ marcadas: await servicio.marcarTodasLeidas(usuarioDe(req)) });
  });

  router.get('/push/configuracion', (_req, res) => {
    res.json(servicio.configuracionPush());
  });

  router.post('/push/suscripciones', async (req, res) => {
    await servicio.suscribirPush(usuarioDe(req), esquemaSuscripcionPush.parse(req.body), req.get('user-agent') ?? null);
    res.status(204).end();
  });

  router.post('/push/prueba', async (req, res) => {
    res.json(await servicio.probarPush(usuarioDe(req), esquemaPruebaPush.parse(req.body ?? {}).estilo));
  });

  router.delete('/push/suscripciones', async (req, res) => {
    await servicio.desuscribirPush(usuarioDe(req), esquemaBajaPush.parse(req.body).endpoint);
    res.status(204).end();
  });

  router.post('/:id/leer', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    await servicio.marcarLeida(usuarioDe(req), id);
    res.status(204).end();
  });

  return router;
}
