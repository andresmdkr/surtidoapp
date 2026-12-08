import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { z } from 'zod';
import type { ServicioPedidoPorTexto } from './pedido-por-texto.servicio.js';
import type { ServicioSugerencias } from './sugerencias.servicio.js';

const esquemaTexto = z.object({ texto: z.string({ required_error: 'Escribí lo que necesitás' }) });

/** Sugerencias para el comercio a partir de su historial de pedidos. */
export function crearRutasSugerencias(servicio: ServicioSugerencias, porTexto: ServicioPedidoPorTexto, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('pedidos:crear'));

  // Lo que suele pedir y ya le toca volver a pedir.
  router.get('/pedido', async (req, res) => {
    res.json(await servicio.pedidoSugerido(usuarioDe(req)));
  });

  // Qué ayudas inteligentes están activadas (el pedido por texto necesita la clave de la API).
  router.get('/capacidades', (_req, res) => {
    res.json({ pedidoPorTexto: porTexto.disponible });
  });

  // Interpreta lo que el comercio escribió o dictó y lo traduce a productos del catálogo (propone; el comercio confirma).
  router.post('/texto', async (req, res) => {
    res.json(await porTexto.interpretar(usuarioDe(req), esquemaTexto.parse(req.body ?? {}).texto));
  });

  return router;
}
