import pg from 'pg';
import { logger } from '../config/logger.js';

const { Pool, types } = pg;

// NUMERIC se devuelve como string para no perder precisión con importes (nunca como float).
// Las fechas DATE también se dejan como string 'aaaa-mm-dd' para evitar corrimientos de zona horaria.
types.setTypeParser(1082, (valor) => valor);

export type Pool = pg.Pool;
export type Cliente = pg.PoolClient;

export function crearPool(databaseUrl: string): Pool {
  const pool = new Pool({ connectionString: databaseUrl, max: 10 });
  // Un servidor de base de datos en la nube puede cortar conexiones inactivas: sin este manejador, ese aviso
  // tumbaría todo el proceso. El pool descarta la conexión rota y abre otra cuando hace falta.
  pool.on('error', (error) => logger.warn({ err: error }, 'Una conexión inactiva con la base de datos se cortó'));
  return pool;
}

/** Ejecuta `fn` dentro de una transacción: confirma si termina bien y revierte si lanza un error. */
export async function enTransaccion<T>(pool: Pool, fn: (cliente: Cliente) => Promise<T>): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}
