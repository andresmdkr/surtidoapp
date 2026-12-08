import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { detallesDeZod, ErrorApp } from '../errores.js';

export const rutaNoEncontrada: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { codigo: 'RUTA_NO_ENCONTRADA', mensaje: 'Recurso no encontrado' } });
};

/** Convierte cualquier error en una respuesta JSON uniforme: `{ error: { codigo, mensaje, detalles? } }`. */
export const manejarErrores: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof ErrorApp) {
    res.status(error.estado).json({
      error: { codigo: error.codigo, mensaje: error.message, ...(error.detalles ? { detalles: error.detalles } : {}) },
    });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({
      error: { codigo: 'DATOS_INVALIDOS', mensaje: 'Los datos enviados no son válidos', detalles: detallesDeZod(error) },
    });
    return;
  }
  // Errores de body-parser (JSON mal formado o cuerpo demasiado grande).
  const tipo = (error as { type?: string }).type;
  if (tipo === 'entity.parse.failed') {
    res.status(400).json({ error: { codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la petición no es un JSON válido' } });
    return;
  }
  if (tipo === 'entity.too.large') {
    res.status(413).json({ error: { codigo: 'CUERPO_DEMASIADO_GRANDE', mensaje: 'La petición es demasiado grande' } });
    return;
  }
  logger.error({ err: error }, 'Error no controlado');
  res.status(500).json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'Error interno del servidor' } });
};
