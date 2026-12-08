import { Router, type Request } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import {
  esquemaCrearUsuario,
  esquemaEditarUsuario,
  esquemaId,
  esquemaListado,
} from './usuarios.esquemas.js';
import type { ServicioUsuarios } from './usuarios.servicio.js';

const ipDe = (req: Request): string | null => req.ip ?? null;

export function crearRutasUsuarios(servicio: ServicioUsuarios, { autenticar }: Autenticacion): Router {
  const router = Router();
  // Todo este módulo es solo para quien puede gestionar usuarios (administrador).
  router.use(autenticar, requierePermiso('usuarios:gestionar'));

  router.get('/', async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaListado.parse(req.query)));
  });

  router.post('/', async (req, res) => {
    const resultado = await servicio.crear(usuarioDe(req), esquemaCrearUsuario.parse(req.body), ipDe(req));
    res.status(201).json(resultado);
  });

  router.get('/:id', async (req, res) => {
    const { id } = esquemaId.parse(req.params);
    res.json(await servicio.obtener(usuarioDe(req), id));
  });

  router.patch('/:id', async (req, res) => {
    const { id } = esquemaId.parse(req.params);
    res.json(await servicio.editar(usuarioDe(req), id, esquemaEditarUsuario.parse(req.body), ipDe(req)));
  });

  router.post('/:id/restablecer-password', async (req, res) => {
    const { id } = esquemaId.parse(req.params);
    res.json(await servicio.restablecerPassword(usuarioDe(req), id, ipDe(req)));
  });

  return router;
}
