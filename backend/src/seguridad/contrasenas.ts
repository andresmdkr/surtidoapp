import { randomInt } from 'node:crypto';
import argon2 from 'argon2';
import { z } from 'zod';
import { env } from '../config/env.js';

// En pruebas se usan parámetros livianos para que no tarden; en producción, los recomendados por OWASP.
const parametros =
  env.NODE_ENV === 'test'
    ? { memoryCost: 4096, timeCost: 2, parallelism: 1 }
    : { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashearPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, ...parametros });
}

export async function verificarPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

// Se verifica contra este hash cuando el email no existe, para que la respuesta tarde lo mismo
// y no se pueda averiguar qué emails están registrados midiendo tiempos.
let hashFalso: Promise<string> | undefined;
export async function verificarContraFalso(password: string): Promise<void> {
  hashFalso ??= hashearPassword('contraseña-que-nadie-usa');
  await verificarPassword(await hashFalso, password);
}

/** Política de contraseñas: 8 a 128 caracteres, con al menos una letra y un número. */
export const esquemaPassword = z
  .string({ required_error: 'La contraseña es obligatoria' })
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128, 'La contraseña no puede superar los 128 caracteres')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'La contraseña debe tener al menos una letra y un número');

const LETRAS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const NUMEROS = '23456789';

/** Contraseña temporal legible (sin caracteres ambiguos como 0/O o 1/l) que cumple la política. */
export function generarPasswordTemporal(largo = 12): string {
  const todos = LETRAS + NUMEROS;
  const caracteres = [LETRAS[randomInt(LETRAS.length)]!, NUMEROS[randomInt(NUMEROS.length)]!];
  while (caracteres.length < largo) caracteres.push(todos[randomInt(todos.length)]!);
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j]!, caracteres[i]!];
  }
  return caracteres.join('');
}
