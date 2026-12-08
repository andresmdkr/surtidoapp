import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Pool } from '../../db/pool.js';
import { ErrorApp } from '../../errores.js';

export const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_BYTES_IMAGEN = 2 * 1024 * 1024;

const PREFIJO_URL = '/uploads/productos/';
const NOMBRE_VALIDO = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const TIPO_POR_EXTENSION = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/**
 * Detecta el tipo REAL de la imagen por su contenido (los primeros bytes), sin confiar en el
 * Content-Type ni en el nombre que mande el cliente: así no se puede subir otro tipo de archivo
 * haciéndolo pasar por imagen.
 */
export function detectarImagen(datos: Buffer): { extension: 'jpg' | 'png' | 'webp' } | null {
  if (datos.length >= 3 && datos[0] === 0xff && datos[1] === 0xd8 && datos[2] === 0xff) return { extension: 'jpg' };
  if (datos.length >= 8 && datos.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { extension: 'png' };
  if (datos.length >= 12 && datos.subarray(0, 4).toString('ascii') === 'RIFF' && datos.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { extension: 'webp' };
  }
  return null;
}

/**
 * Guarda la imagen en la base con un nombre aleatorio (no adivinable ni manipulable) y devuelve su URL pública.
 * Persiste aunque el servidor se reinicie o se vuelva a desplegar.
 */
export async function guardarImagenDeProducto(pool: Pool, distribuidoraId: number, datos: Buffer): Promise<string> {
  if (datos.length === 0) throw new ErrorApp(400, 'IMAGEN_VACIA', 'No se recibió ninguna imagen');
  const tipo = detectarImagen(datos);
  if (!tipo) throw new ErrorApp(415, 'IMAGEN_INVALIDA', 'El archivo no es una imagen válida. Usá JPG, PNG o WebP.');
  const nombre = `${randomUUID()}.${tipo.extension}`;
  await pool.query('INSERT INTO imagenes_producto (nombre, distribuidora_id, tipo, datos) VALUES ($1, $2, $3, $4)', [nombre, distribuidoraId, TIPO_POR_EXTENSION[tipo.extension], datos]);
  return `${PREFIJO_URL}${nombre}`;
}

/** Borra una imagen anterior. Solo toca imágenes con el formato de nombre que genera el sistema. */
export async function borrarImagenDeProducto(pool: Pool, distribuidoraId: number, url: string | null): Promise<void> {
  if (!url?.startsWith(PREFIJO_URL)) return;
  const nombre = url.slice(PREFIJO_URL.length);
  if (!NOMBRE_VALIDO.test(nombre)) return;
  await pool.query('DELETE FROM imagenes_producto WHERE nombre = $1 AND distribuidora_id = $2', [nombre, distribuidoraId]);
}

/**
 * Sirve una imagen guardada en la base: solo lectura, con un nombre imposible de adivinar, sin que el navegador la
 * interprete como otro tipo y con caché larga (el nombre cambia cada vez que se reemplaza). Si no está en la base
 * pasa al siguiente manejador (por ejemplo, la carpeta de archivos de versiones anteriores).
 */
export function servirImagenDeProducto(pool: Pool): RequestHandler {
  return async (req, res, siguiente) => {
    try {
      const nombre = String(req.params.nombre ?? '');
      if (!NOMBRE_VALIDO.test(nombre)) return siguiente();
      const { rows } = await pool.query<{ tipo: string; datos: Buffer }>('SELECT tipo, datos FROM imagenes_producto WHERE nombre = $1', [nombre]);
      if (!rows[0]) return siguiente();
      res.setHeader('Content-Type', rows[0].tipo);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      res.send(rows[0].datos);
    } catch (error) {
      siguiente(error);
    }
  };
}
