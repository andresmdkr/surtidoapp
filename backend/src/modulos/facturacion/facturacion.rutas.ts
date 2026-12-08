import { Router } from 'express';
import { requiereAlgunPermiso, requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { esquemaParametroId } from '../../utilidades/esquemas.js';
import { generarPdfFactura } from './factura-pdf.js';
import { esquemaAnularFactura, esquemaConfiguracionFacturacion, esquemaFiltrosFacturas, esquemaFiltrosPendientes } from './facturacion.esquemas.js';
import type { ServicioFacturacion } from './facturacion.servicio.js';

/** Configuración y estado de la facturación (distribuidora). */
export function crearRutasFacturacion(servicio: ServicioFacturacion, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);

  router.get('/estado', requierePermiso('facturas:ver_todas'), async (req, res) => {
    res.json(await servicio.estado(usuarioDe(req)));
  });

  // Comprueba la delegación en ARCA (hace una consulta real a ARCA: tiene el mismo permiso que configurar).
  router.post('/verificar-delegacion', requierePermiso('facturas:emitir'), async (req, res) => {
    res.json(await servicio.verificarDelegacion(usuarioDe(req), req.ip ?? null));
  });

  router.patch('/configuracion', requierePermiso('facturas:emitir'), async (req, res) => {
    res.json(await servicio.actualizarConfiguracion(usuarioDe(req), esquemaConfiguracionFacturacion.parse(req.body), req.ip ?? null));
  });

  router.get('/pendientes', requierePermiso('facturas:ver_todas'), async (req, res) => {
    res.json(await servicio.pendientes(usuarioDe(req), esquemaFiltrosPendientes.parse(req.query)));
  });

  return router;
}

/** Facturas: el personal las ve todas; cada comercio, solo las suyas. */
export function crearRutasFacturas(servicio: ServicioFacturacion, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar);
  const ver = requiereAlgunPermiso('facturas:ver_todas', 'facturas:ver_propias');

  router.get('/', ver, async (req, res) => {
    res.json(await servicio.listar(usuarioDe(req), esquemaFiltrosFacturas.parse(req.query)));
  });

  router.get('/:id', ver, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.obtener(usuarioDe(req), id));
  });

  // Anular una factura emitida: se emite la nota de crédito que la compensa (ARCA no permite borrar comprobantes).
  router.post('/:id/anular', requierePermiso('facturas:emitir'), async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    res.json(await servicio.anular(usuarioDe(req), id, esquemaAnularFactura.parse(req.body ?? {}).motivo, req.ip ?? null));
  });

  router.get('/:id/pdf', ver, async (req, res) => {
    const { id } = esquemaParametroId.parse(req.params);
    const datos = await servicio.datosParaPdf(usuarioDe(req), id);
    const pdf = await generarPdfFactura(datos);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${datos.factura.esNotaCredito ? 'nota-de-credito' : 'factura'}-${datos.factura.tipo}-${datos.factura.numeroCompleto}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  });

  return router;
}
