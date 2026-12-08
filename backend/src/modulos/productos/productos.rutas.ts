import express, { Router } from 'express';
import { ErrorApp } from '../../errores.js';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { MAX_BYTES_IMAGEN, TIPOS_IMAGEN } from './imagenes.js';
import {
  esquemaActualizarPrecios,
  esquemaCrearProducto,
  esquemaEditarProducto,
  esquemaFiltrosCatalogo,
  esquemaFiltrosProductos,
  esquemaSecciones,
} from './productos.esquemas.js';
import type { ServicioLecturaDeEtiqueta } from './lectura-de-etiqueta.servicio.js';
import type { ServicioProductos } from './productos.servicio.js';

/** Gestión de productos (administrador). */
export function crearRutasProductos(servicio: ServicioProductos, { autenticar }: Autenticacion, etiquetas: ServicioLecturaDeEtiqueta): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('productos:gestionar'));

  router.get('/', async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaFiltrosProductos.parse(req.query)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await servicio.crear(usuarioDe(req), esquemaCrearProducto.parse(req.body), req.ip ?? null));
  });

  // Cambio de precios de varios productos a la vez (antes de las rutas con :id).
  router.post('/precios', async (req, res) => {
    res.json(await servicio.actualizarPrecios(usuarioDe(req), esquemaActualizarPrecios.parse(req.body), req.ip ?? null));
  });

  // El asistente lee la etiqueta de una foto y propone los datos de la ficha (no guarda nada).
  router.get('/leer-etiqueta', (_req, res) => {
    res.json({ disponible: etiquetas.disponible });
  });
  router.post('/leer-etiqueta', express.raw({ type: [...TIPOS_IMAGEN], limit: MAX_BYTES_IMAGEN }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new ErrorApp(415, 'IMAGEN_INVALIDA', 'Mandá la imagen como JPG, PNG o WebP (Content-Type image/jpeg, image/png o image/webp).');
    res.json(await etiquetas.leer(usuarioDe(req), req.body, req.ip ?? null));
  });

  router.get('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.obtener(usuarioDe(req), id));
  });

  router.patch('/:id', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.editar(usuarioDe(req), id, esquemaEditarProducto.parse(req.body), req.ip ?? null));
  });

  // La imagen se manda como cuerpo binario (Content-Type: image/jpeg, image/png o image/webp), de hasta 2 MB.
  router.put(
    '/:id/imagen',
    express.raw({ type: [...TIPOS_IMAGEN], limit: MAX_BYTES_IMAGEN }),
    async (req, res) => {
      const { id } = esquemaParametroId.parse(req.params);
      if (!Buffer.isBuffer(req.body)) {
        throw new ErrorApp(415, 'IMAGEN_INVALIDA', 'Mandá la imagen como JPG, PNG o WebP (Content-Type image/jpeg, image/png o image/webp).');
      }
      res.json(await servicio.guardarImagen(usuarioDe(req), id, req.body, req.ip ?? null));
    },
  );

  router.delete('/:id/imagen', async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.quitarImagen(usuarioDe(req), id, req.ip ?? null));
  });

  return router;
}

/** Catálogo de solo lectura para quien arma pedidos (comercio, vendedor, administrador). */
export function crearRutasCatalogo(servicio: ServicioProductos, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('productos:ver'));
  // Portada por secciones y etiquetas para filtrar (antes de la ruta general).
  router.get('/secciones', async (req, res) => {
    res.json(await servicio.secciones(usuarioDe(req), esquemaSecciones.parse(req.query).limite));
  });
  router.get('/etiquetas', async (req, res) => {
    res.json(await servicio.etiquetasDelCatalogo(usuarioDe(req)));
  });
  router.get('/', async (req, res) => {
    res.json(await servicio.catalogo(usuarioDe(req), esquemaFiltrosCatalogo.parse(req.query)));
  });
  return router;
}
