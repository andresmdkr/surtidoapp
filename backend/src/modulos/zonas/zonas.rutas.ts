import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaZona, type ServicioZonas } from './zonas.servicio.js';

export function crearRutasZonas(servicio: ServicioZonas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  // Ver las zonas: quien ve comercios o reparte. Modificarlas: quien gestiona zonas (administrador).
  router.get('/', requierePermiso('comercios:ver'), async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req)));
  });

  router.post('/', requierePermiso('zonas:gestionar'), async (req, res) => {
    res.status(201).json(await servicio.crear(usuarioDe(req), esquemaZona.parse(req.body), req.ip ?? null));
  });

  router.put('/:id', requierePermiso('zonas:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editar(usuarioDe(req), id, esquemaZona.parse(req.body), req.ip ?? null));
  });

  router.delete('/:id', requierePermiso('zonas:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    await servicio.eliminar(usuarioDe(req), id, req.ip ?? null);
    res.status(204).end();
  });

  return router;
}
