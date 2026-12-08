import { Router } from 'express';
import { requierePermiso, usuarioDe, type Autenticacion } from '../../middlewares/autenticacion.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import type { Pool } from '../../db/pool.js';
import { tablaACsv } from './csv.js';
import { esquemaFiltrosReporte, esquemaNombreReporte } from './reportes.esquemas.js';
import type { ServicioReportes } from './reportes.servicio.js';

/** Resumen y reportes de ventas: administrador y vendedor (permiso `reportes:ver`). */
export function crearRutasReportes(servicio: ServicioReportes, pool: Pool, { autenticar }: Autenticacion): Router {
  const router = Router();
  router.use(autenticar, requierePermiso('reportes:ver'));

  router.get('/resumen', async (req, res) => {
    res.json(await servicio.resumen(usuarioDe(req)));
  });

  router.get('/:nombre', async (req, res) => {
    const { nombre } = esquemaNombreReporte.parse(req.params);
    const filtros = esquemaFiltrosReporte.parse(req.query);
    const actor = usuarioDe(req);
    const tabla = await servicio.generar(actor, nombre, filtros);
    if (filtros.formato === 'csv') {
      // Exportar datos del negocio es una acción sensible: queda en la auditoría.
      await registrarAuditoria(pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reporte.exportar', entidad: 'reporte', datos: { nombre, desde: tabla.desde, hasta: tabla.hasta }, ip: req.ip ?? null });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}-${tabla.desde}_${tabla.hasta}.csv"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(tablaACsv(tabla));
      return;
    }
    res.json(tabla);
  });

  return router;
}
