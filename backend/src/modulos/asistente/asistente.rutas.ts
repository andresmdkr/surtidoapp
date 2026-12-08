import { Router } from 'express';
import { z } from 'zod';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import type { ServicioAsistente } from './asistente.servicio.js';
import { esquemaPedirMensaje, type ServicioResumenDelDia } from './resumen-del-dia.servicio.js';

const esquemaPregunta = z.object({
  pregunta: z.string({ required_error: 'Escribí tu pregunta' }),
  historial: z.array(z.object({ rol: z.enum(['usuario', 'asistente']), texto: z.string().max(4000) })).max(20).default([]),
});

/** El asistente de gestión: quien puede ver los reportes de la distribuidora puede conversar con sus datos. */
export function crearRutasAsistente(servicio: ServicioAsistente, resumenDelDia: ServicioResumenDelDia, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('reportes:ver'));

  router.get('/capacidades', (_req, res) => {
    res.json({ disponible: servicio.disponible });
  });

  router.post('/preguntar', async (req, res) => {
    const { pregunta, historial } = esquemaPregunta.parse(req.body ?? {});
    res.json(await servicio.preguntar(usuarioDe(req), pregunta, historial));
  });

  router.get('/resumen-del-dia', async (req, res) => {
    res.json(await resumenDelDia.resumen(usuarioDe(req), req.query.actualizar === '1'));
  });

  router.post('/mensaje', async (req, res) => {
    res.json(await resumenDelDia.redactarMensaje(usuarioDe(req), esquemaPedirMensaje.parse(req.body ?? {})));
  });

  return router;
}
