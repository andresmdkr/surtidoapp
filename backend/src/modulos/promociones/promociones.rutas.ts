import express, { Router } from 'express';
import { ErrorApp } from '../../errores.js';
import { MAX_BYTES_IMAGEN, TIPOS_IMAGEN } from '../productos/imagenes.js';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaCrearLote, esquemaCrearPromocion, esquemaEditarLote, esquemaEditarPromocion, esquemaParametroLote } from './promociones.esquemas.js';
import type { ServicioPromociones } from './promociones.servicio.js';

/** Gestión de ofertas: la hace quien gestiona los precios. El comercio las ve en el catálogo (`/api/catalogo?ofertas=1`). */
/** Las promociones vigentes para el comercio (y quien arma pedidos): se montan en `/api/catalogo/campanas`. */
export function crearRutasCampanas(servicio: ServicioPromociones, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('productos:ver'));
  router.get('/', async (req, res) => {
    res.json(await servicio.campanas(usuarioDe(req)));
  });
  return router;
}

const imagenCruda = express.raw({ type: [...TIPOS_IMAGEN], limit: MAX_BYTES_IMAGEN });
const exigirImagen = (cuerpo: unknown): Buffer => {
  if (!Buffer.isBuffer(cuerpo)) throw new ErrorApp(415, 'IMAGEN_INVALIDA', 'Mandá la imagen como JPG, PNG o WebP (Content-Type image/jpeg, image/png o image/webp).');
  return cuerpo;
};

export function crearRutasPromociones(servicio: ServicioPromociones, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('productos:gestionar'));

  router.get('/', async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await servicio.crear(usuarioDe(req), esquemaCrearPromocion.parse(req.body), req.ip ?? null));
  });

  // Varias ofertas juntas (una marca, una categoría, una selección) con el mismo descuento, que se administran a la vez.
  router.post('/lote', async (req, res) => {
    res.status(201).json(await servicio.crearLote(usuarioDe(req), esquemaCrearLote.parse(req.body), req.ip ?? null));
  });

  // El afiche (imagen) de una promoción de varios productos o de una oferta suelta.
  router.put('/lote/:lote/imagen', imagenCruda, async (req, res) => {
    const { lote } = esquemaParametroLote.parse(req.params);
    res.json(await servicio.guardarImagen(usuarioDe(req), { lote }, exigirImagen(req.body), req.ip ?? null));
  });
  router.delete('/lote/:lote/imagen', async (req, res) => {
    const { lote } = esquemaParametroLote.parse(req.params);
    res.json(await servicio.quitarImagen(usuarioDe(req), { lote }, req.ip ?? null));
  });
  router.put('/:id/imagen', imagenCruda, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json((await servicio.guardarImagen(usuarioDe(req), { id }, exigirImagen(req.body), req.ip ?? null))[0]);
  });
  router.delete('/:id/imagen', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json((await servicio.quitarImagen(usuarioDe(req), { id }, req.ip ?? null))[0]);
  });

  router.patch('/lote/:lote', async (req, res) => {
    const { lote } = esquemaParametroLote.parse(req.params);
    res.json(await servicio.editarLote(usuarioDe(req), lote, esquemaEditarLote.parse(req.body), req.ip ?? null));
  });

  router.delete('/lote/:lote', async (req, res) => {
    const { lote } = esquemaParametroLote.parse(req.params);
    await servicio.eliminarLote(usuarioDe(req), lote, req.ip ?? null);
    res.status(204).end();
  });

  router.patch('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editar(usuarioDe(req), id, esquemaEditarPromocion.parse(req.body), req.ip ?? null));
  });

  router.delete('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    await servicio.eliminar(usuarioDe(req), id, req.ip ?? null);
    res.status(204).end();
  });

  return router;
}
