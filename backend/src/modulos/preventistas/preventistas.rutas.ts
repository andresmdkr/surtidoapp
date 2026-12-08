import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import type { ServicioPreventistas } from './preventistas.servicio.js';

/** El día del preventista: sus ventas del mes, su comisión estimada y la ruta de visitas de su cartera. */
export function crearRutasPreventistas(servicio: ServicioPreventistas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  router.get('/mi-resumen', requierePermiso('pedidos:ver_cartera'), async (req, res) => {
    res.json(await servicio.miResumen(usuarioDe(req)));
  });

  return router;
}
