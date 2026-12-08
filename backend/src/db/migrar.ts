import path from 'node:path';
import { runner } from 'node-pg-migrate';

const carpetaMigraciones = path.resolve(import.meta.dirname, '../../migrations');

/** Aplica las migraciones pendientes (`arriba`) o revierte la última (`abajo`). */
export async function migrar(
  databaseUrl: string,
  direccion: 'arriba' | 'abajo' = 'arriba',
): Promise<string[]> {
  const aplicadas = await runner({
    databaseUrl,
    dir: carpetaMigraciones,
    direction: direccion === 'arriba' ? 'up' : 'down',
    count: direccion === 'arriba' ? Infinity : 1,
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    log: () => {},
  });
  return aplicadas.map((m) => m.name);
}
