import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaAsignarZona, esquemaCrearComercio, esquemaEditarComercio, esquemaFiltrosComercios } from './comercios.esquemas.js';
import type { ServicioComercios } from './comercios.servicio.js';

export function crearRutasComercios(servicio: ServicioComercios, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  // Ver comercios: administrador, vendedor y repartidor (el preventista, solo los de su cartera). Alta y edición: solo quien gestiona comercios.
  router.get('/', requierePermiso('comercios:ver'), async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaFiltrosComercios.parse(req.query)));
  });

  router.post('/', requierePermiso('comercios:gestionar'), async (req, res) => {
    res.status(201).json(await servicio.crear(usuarioDe(req), esquemaCrearComercio.parse(req.body), req.ip ?? null));
  });

  // Mapa de comercios y búsqueda de ubicaciones (antes de las rutas con :id).
  router.get('/mapa', requierePermiso('comercios:ver'), async (req, res) => {
    res.json(await servicio.mapa(usuarioDe(req)));
  });

  // Preventistas a los que se les puede asignar un comercio (formulario del comercio).
  router.get('/preventistas', requierePermiso('comercios:gestionar'), async (req, res) => {
    res.json(await servicio.preventistas(usuarioDe(req)));
  });

  // Asignar el preventista a todos los comercios de una zona (antes de las rutas con :id).
  router.post('/asignar-zona', requierePermiso('comercios:gestionar'), async (req, res) => {
    res.json(await servicio.asignarZona(usuarioDe(req), esquemaAsignarZona.parse(req.body), req.ip ?? null));
  });

  router.post('/ubicar-pendientes', requierePermiso('comercios:gestionar'), async (req, res) => {
    res.json(await servicio.ubicarPendientes(usuarioDe(req), req.ip ?? null));
  });

  router.post('/:id/ubicar', requierePermiso('comercios:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.ubicar(usuarioDe(req), id, req.ip ?? null));
  });

  router.get('/:id', requierePermiso('comercios:ver'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.obtener(usuarioDe(req), id));
  });

  router.patch('/:id', requierePermiso('comercios:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editar(usuarioDe(req), id, esquemaEditarComercio.parse(req.body), req.ip ?? null));
  });

  return router;
}
