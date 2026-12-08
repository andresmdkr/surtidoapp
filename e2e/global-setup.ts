import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** DATABASE_URL del entorno o, si no está, la del .env de la raíz. */
function urlDeLaBase(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const texto = readFileSync(resolve(import.meta.dirname, '../.env'), 'utf8');
  const linea = texto.split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
  if (!linea) throw new Error('No se encontró DATABASE_URL (ni en el entorno ni en .env).');
  return linea.slice('DATABASE_URL='.length).trim();
}

/** Deja la base local con la demostración definitiva: así cada corrida arranca igual. Nunca toca una base que no sea local. */
export default function prepararBase(): void {
  const { hostname } = new URL(urlDeLaBase());
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error(`Las pruebas de punta a punta borran la base de datos: se niegan a correr contra «${hostname}». Usá una base local.`);
  }
  execFileSync('npm', ['run', 'db:demo-definitiva', '--', '--confirmar'], { cwd: resolve(import.meta.dirname, '..'), stdio: 'ignore', shell: true });
}
