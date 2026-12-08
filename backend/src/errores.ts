import type { ZodError } from 'zod';

/** Error esperado de la aplicación: se responde al cliente con su estado HTTP y un código estable. */
export class ErrorApp extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalles?: unknown,
  ) {
    super(mensaje);
    this.name = 'ErrorApp';
  }
}

export const datosInvalidos = (mensaje = 'Los datos enviados no son válidos', detalles?: unknown): ErrorApp =>
  new ErrorApp(400, 'DATOS_INVALIDOS', mensaje, detalles);

export const noAutenticado = (mensaje = 'Necesitás iniciar sesión'): ErrorApp =>
  new ErrorApp(401, 'NO_AUTENTICADO', mensaje);

export const prohibido = (mensaje = 'No tenés permiso para hacer esto'): ErrorApp =>
  new ErrorApp(403, 'PROHIBIDO', mensaje);

export const noEncontrado = (recurso = 'El recurso'): ErrorApp =>
  new ErrorApp(404, 'NO_ENCONTRADO', `${recurso} no existe`);

export const conflicto = (mensaje: string, codigo = 'CONFLICTO'): ErrorApp =>
  new ErrorApp(409, codigo, mensaje);

/** Resume los errores de validación de zod en una lista legible: `[{ campo, mensaje }]`. */
export function detallesDeZod(error: ZodError): { campo: string; mensaje: string }[] {
  return error.issues.map((i) => ({ campo: i.path.join('.') || '(general)', mensaje: i.message }));
}
