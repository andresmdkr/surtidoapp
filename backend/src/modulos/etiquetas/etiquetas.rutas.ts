import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaEtiqueta, esquemaProductosDeEtiqueta, type ServicioEtiquetas } from './etiquetas.servicio.js';

/** Etiquetas de productos: las administra quien gestiona el catálogo. */
export function crearRutasEtiquetas(servicio: ServicioEtiquetas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('productos:gestionar'));

  router.get('/', async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req)));
  });

  router.post('/', async (req, res) => {
    const { nombre } = esquemaEtiqueta.parse(req.body);
    res.status(201).json(await servicio.crear(usuarioDe(req), nombre, req.ip ?? null));
  });

  router.patch('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const { nombre } = esquemaEtiqueta.parse(req.body);
    res.json(await servicio.renombrar(usuarioDe(req), id, nombre, req.ip ?? null));
  });

  router.delete('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    await servicio.eliminar(usuarioDe(req), id, req.ip ?? null);
    res.status(204).end();
  });

  // Poner o sacar la etiqueta a varios productos de una vez.
  router.put('/:id/productos', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.modificarProductos(usuarioDe(req), id, esquemaProductosDeEtiqueta.parse(req.body), req.ip ?? null));
  });

  return router;
}
