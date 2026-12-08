import pg from 'pg';

/** Separa el nombre de la base y arma la URL de la base "postgres" (para crear/borrar bases). */
export function partesDeUrl(databaseUrl: string): { nombre: string; urlAdmin: string } {
  const url = new URL(databaseUrl);
  const nombre = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-zA-Z0-9_]+$/.test(nombre)) {
    throw new Error(`Nombre de base inválido: "${nombre}" (solo letras, números y guion bajo)`);
  }
  url.pathname = '/postgres';
  return { nombre, urlAdmin: url.toString() };
}

/** URL de la base de pruebas: la misma que DATABASE_URL con el sufijo `_test`. */
export function urlDePrueba(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  const nombre = decodeURIComponent(url.pathname.slice(1));
  url.pathname = `/${nombre.endsWith('_test') ? nombre : `${nombre}_test`}`;
  return url.toString();
}

/** Crea la base si todavía no existe. Devuelve true si la creó. */
export async function asegurarBase(databaseUrl: string): Promise<boolean> {
  const { nombre, urlAdmin } = partesDeUrl(databaseUrl);
  const cliente = new pg.Client({ connectionString: urlAdmin });
  await cliente.connect();
  try {
    const { rowCount } = await cliente.query('SELECT 1 FROM pg_database WHERE datname = $1', [nombre]);
    if (rowCount) return false;
    await cliente.query(`CREATE DATABASE "${nombre}" ENCODING 'UTF8'`);
    return true;
  } finally {
    await cliente.end();
  }
}

/** Borra todo el contenido de la base (esquema public). Nunca se permite en producción. */
export async function vaciarBase(databaseUrl: string): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Por seguridad, vaciar la base no está permitido con NODE_ENV=production');
  }
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    await cliente.query('DROP SCHEMA public CASCADE');
    await cliente.query('CREATE SCHEMA public');
  } finally {
    await cliente.end();
  }
}
