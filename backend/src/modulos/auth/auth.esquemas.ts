import { z } from 'zod';
import { esquemaPassword } from '../../seguridad/contrasenas.js';

const email = z
  .string({ required_error: 'El email es obligatorio' })
  .trim()
  .toLowerCase()
  .max(254, 'El email es demasiado largo')
  .email('El email no es válido');

export const esquemaLogin = z.object({
  email,
  // Al iniciar sesión no se aplica la política: solo se comprueba que haya algo escrito.
  password: z.string({ required_error: 'La contraseña es obligatoria' }).min(1, 'La contraseña es obligatoria').max(128),
});

export const esquemaCambioPassword = z.object({
  passwordActual: z.string({ required_error: 'La contraseña actual es obligatoria' }).min(1).max(128),
  passwordNueva: esquemaPassword,
});

export const esquemaOlvidePassword = z.object({ email });

export const esquemaRestablecerPassword = z.object({
  token: z.string({ required_error: 'Falta el token' }).min(20).max(200),
  password: esquemaPassword,
});
