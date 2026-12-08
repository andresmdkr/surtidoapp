import { env } from '../../config/env.js';
import { asegurarBase, vaciarBase } from '../admin.js';
import { migrar } from '../migrar.js';
import { crearPool } from '../pool.js';
import { CREDENCIALES_DE_DESARROLLO, sembrar } from '../seed/sembrar.js';

const comandos = ['migrar', 'bajar', 'seed', 'reset'] as const;
type Comando = (typeof comandos)[number];

async function ejecutarSeed(): Promise<void> {
  const pool = crearPool(env.DATABASE_URL);
  try {
    const resumen = await sembrar(pool);
    console.log('Datos de ejemplo cargados:');
    for (const [clave, valor] of Object.entries(resumen)) console.log(`  ${clave}: ${valor}`);
    console.log('\nUsuarios de desarrollo (contraseña para todos):', CREDENCIALES_DE_DESARROLLO.password);
    console.log(`  Administrador: ${CREDENCIALES_DE_DESARROLLO.admin}`);
    console.log(`  Comercio de ejemplo: ${CREDENCIALES_DE_DESARROLLO.comercio}`);
  } finally {
    await pool.end();
  }
}

async function main(comando: Comando): Promise<void> {
  if (comando === 'reset') {
    if (env.NODE_ENV === 'production') throw new Error('db:reset no está permitido en producción');
    if (await asegurarBase(env.DATABASE_URL)) console.log('Base de datos creada.');
    await vaciarBase(env.DATABASE_URL);
    console.log('Base vaciada.');
  } else {
    await asegurarBase(env.DATABASE_URL);
  }

  if (comando === 'migrar' || comando === 'reset') {
    const aplicadas = await migrar(env.DATABASE_URL);
    console.log(aplicadas.length ? `Migraciones aplicadas: ${aplicadas.join(', ')}` : 'No hay migraciones pendientes.');
  }
  if (comando === 'bajar') {
    const revertidas = await migrar(env.DATABASE_URL, 'abajo');
    console.log(revertidas.length ? `Migración revertida: ${revertidas.join(', ')}` : 'Nada para revertir.');
  }
  if (comando === 'seed' || comando === 'reset') await ejecutarSeed();
}

const comando = process.argv[2] as Comando | undefined;
if (!comando || !comandos.includes(comando)) {
  console.error(`Uso: tsx src/db/cli.ts <${comandos.join('|')}>`);
  process.exit(1);
}

main(comando).catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
