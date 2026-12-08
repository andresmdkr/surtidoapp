import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import {
  esquemaAnulacion,
  esquemaCambioEstado,
  esquemaFiltroCobros,
  esquemaFiltroDistribuidoras,
  esquemaGenerarCobro,
  esquemaNuevaDistribuidora,
  esquemaPagoCobro,
  esquemaPlan,
  esquemaSuscripcion,
} from './plataforma.esquemas.js';
import type { ServicioPlataforma } from './plataforma.servicio.js';

/** Panel del dueño de SurtidoAPP. Todo exige el permiso `plataforma:gestionar`, que solo tiene el rol `dueno`. */
export function crearRutasPlataforma(servicio: ServicioPlataforma, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('plataforma:gestionar'));
  const ip = (req: { ip?: string | undefined }): string | null => req.ip ?? null;

  router.get('/resumen', async (_req, res) => {
    res.json(await servicio.resumen());
  });

  router.get('/planes', async (_req, res) => {
    res.json(await servicio.listarPlanes());
  });
  router.post('/planes', async (req, res) => {
    res.status(201).json(await servicio.crearPlan(usuarioDe(req), esquemaPlan.parse(req.body), ip(req)));
  });
  router.put('/planes/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editarPlan(usuarioDe(req), id, esquemaPlan.parse(req.body), ip(req)));
  });

  router.get('/distribuidoras', async (req, res) => {
    res.json(await servicio.listarDistribuidoras(esquemaFiltroDistribuidoras.parse(req.query)));
  });
  router.post('/distribuidoras', async (req, res) => {
    res.status(201).json(await servicio.crearDistribuidora(usuarioDe(req), esquemaNuevaDistribuidora.parse(req.body), ip(req)));
  });
  router.get('/distribuidoras/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.obtenerDistribuidora(id));
  });
  router.put('/distribuidoras/:id/suscripcion', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editarSuscripcion(usuarioDe(req), id, esquemaSuscripcion.parse(req.body), ip(req)));
  });
  router.post('/distribuidoras/:id/estado', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const { estado, motivo } = esquemaCambioEstado.parse(req.body);
    res.json(await servicio.cambiarEstado(usuarioDe(req), id, estado, motivo, ip(req)));
  });
  router.post('/distribuidoras/:id/restablecer-admin', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.restablecerAdmin(usuarioDe(req), id, ip(req)));
  });
  router.post('/distribuidoras/:id/cobros', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.status(201).json(await servicio.generarCobroManual(usuarioDe(req), id, esquemaGenerarCobro.parse(req.body).periodo, ip(req)));
  });

  router.get('/cobros', async (req, res) => {
    res.json(await servicio.listarCobros(esquemaFiltroCobros.parse(req.query)));
  });
  router.post('/cobros/:id/pagar', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.registrarPago(usuarioDe(req), id, esquemaPagoCobro.parse(req.body), ip(req)));
  });
  router.post('/cobros/:id/anular', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.anularCobro(usuarioDe(req), id, esquemaAnulacion.parse(req.body).motivo, ip(req)));
  });

  return router;
}
