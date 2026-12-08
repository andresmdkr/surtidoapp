import { Router } from 'express';
import { prohibido } from '../../errores.js';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { esquemaAnularPago, esquemaFiltrosDeudores, esquemaFiltrosMovimientos, esquemaFiltrosPagos, esquemaRegistrarPago } from './cobranzas.esquemas.js';
import type { ServicioCobranzas } from './cobranzas.servicio.js';

/** Cobranzas de la distribuidora: resumen, deudores, cuenta de cada comercio y pagos. */
export function crearRutasCobranzas(servicio: ServicioCobranzas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);
  const verTodas = requierePermiso('cuenta:ver_todas');

  router.get('/resumen', verTodas, async (req, res) => {
    res.json(await servicio.resumen(usuarioDe(req)));
  });

  router.get('/deudores', verTodas, async (req, res) => {
    res.json(await servicio.deudores(usuarioDe(req), esquemaFiltrosDeudores.parse(req.query)));
  });

  router.get('/comercios/:id/cuenta', verTodas, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.cuenta(usuarioDe(req), id));
  });

  router.get('/comercios/:id/movimientos', verTodas, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const { pagina, limite } = esquemaFiltrosMovimientos.parse(req.query);
    res.json(await servicio.movimientos(usuarioDe(req), id, pagina, limite));
  });

  return router;
}

/** Pagos: el personal los lista y registra; solo el administrador los anula. */
export function crearRutasPagos(servicio: ServicioCobranzas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  router.get('/', requierePermiso('cuenta:ver_todas'), async (req, res) => {
    res.json(await servicio.listarPagos(usuarioDe(req), esquemaFiltrosPagos.parse(req.query)));
  });

  // Los cobros de quien consulta (el repartidor, que no ve las cuentas de los comercios, mira los suyos).
  router.get('/mios', requierePermiso('pagos:registrar'), async (req, res) => {
    res.json(await servicio.misPagos(usuarioDe(req), esquemaFiltrosPagos.parse(req.query)));
  });

  router.post('/', requierePermiso('pagos:registrar'), async (req, res) => {
    const { creado, ...resultado } = await servicio.registrarPago(usuarioDe(req), esquemaRegistrarPago.parse(req.body), req.ip ?? null);
    // 201 si se registró; 200 si fue el reintento de un cobro que ya se había registrado.
    res.status(creado ? 201 : 200).json(resultado);
  });

  router.post('/:id/anular', requierePermiso('pagos:anular'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.anularPago(usuarioDe(req), id, esquemaAnularPago.parse(req.body ?? {}).motivo, req.ip ?? null));
  });

  return router;
}

/** Lo que ve cada comercio de su propia cuenta. */
export function crearRutasMiCuenta(servicio: ServicioCobranzas, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('cuenta:ver_propia'), (req, _res, siguiente) => {
    // Es la cuenta de UN comercio: el personal de la distribuidora usa /api/cobranzas.
    if (usuarioDe(req).rol !== 'comercio') throw prohibido();
    siguiente();
  });

  router.get('/', async (req, res) => {
    res.json(await servicio.cuenta(usuarioDe(req)));
  });

  router.get('/movimientos', async (req, res) => {
    const { pagina, limite } = esquemaFiltrosMovimientos.parse(req.query);
    res.json(await servicio.movimientos(usuarioDe(req), undefined, pagina, limite));
  });

  router.get('/pagos', async (req, res) => {
    res.json(await servicio.listarPagos(usuarioDe(req), esquemaFiltrosPagos.parse(req.query)));
  });

  return router;
}
