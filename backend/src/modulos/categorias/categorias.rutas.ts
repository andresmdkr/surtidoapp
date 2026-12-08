import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaCategoria, type ServicioCategorias } from './categorias.servicio.js';

export function crearRutasCategorias(servicio: ServicioCategorias, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  // Ver las categorías lo puede hacer quien ve el catálogo; modificarlas, solo quien gestiona productos.
  router.get('/', requierePermiso('productos:ver'), async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req)));
  });

  router.post('/', requierePermiso('productos:gestionar'), async (req, res) => {
    const { nombre } = esquemaCategoria.parse(req.body);
    res.status(201).json(await servicio.crear(usuarioDe(req), nombre, req.ip ?? null));
  });

  router.patch('/:id', requierePermiso('productos:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const { nombre } = esquemaCategoria.parse(req.body);
    await servicio.renombrar(usuarioDe(req), id, nombre, req.ip ?? null);
    res.json({ id, nombre });
  });

  router.delete('/:id', requierePermiso('productos:gestionar'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    await servicio.eliminar(usuarioDe(req), id, req.ip ?? null);
    res.status(204).end();
  });

  return router;
}
