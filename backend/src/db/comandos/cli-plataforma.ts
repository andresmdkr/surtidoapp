import { env } from '../../config/env.js';
import { asegurarPlataforma } from '../plataforma.js';
import { crearPool } from '../pool.js';

const AYUDA = `Crea el usuario dueño de SurtidoAPP (el que administra las distribuidoras clientes y sus cobros).

Uso:
  npm run plataforma:iniciar -- --nombre "Tu Nombre" --email vos@ejemplo.com [--password <inicial, mínimo 10 caracteres>]

Si no se indica --password se genera una temporal. En ambos casos el sistema pide cambiarla al ingresar.
Es seguro repetirlo: si ya existe un dueño, no hace nada.
En un servidor (Render) se hace con las variables DUENO_EMAIL, DUENO_NOMBRE y DUENO_PASSWORD_INICIAL.
`;

function leerArgumentos(argv: string[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const clave = argv[i];
    const valor = argv[i + 1];
    if (!clave?.startsWith('--') || valor === undefined) throw new Error(`Argumento inválido cerca de «${clave ?? ''}».\n\n${AYUDA}`);
    mapa.set(clave.slice(2), valor);
  }
  return mapa;
}

async function main(): Promise<void> {
  if (process.argv.length <= 2 || process.argv.includes('--ayuda')) {
    console.log(AYUDA);
    return;
  }
  const args = leerArgumentos(process.argv.slice(2));
  for (const obligatorio of ['nombre', 'email']) {
    if (!args.get(obligatorio)) throw new Error(`Falta --${obligatorio}\n\n${AYUDA}`);
  }
  const password = args.get('password');
  if (password !== undefined && password.length < 10) throw new Error('--password necesita al menos 10 caracteres.');

  const pool = crearPool(env.DATABASE_URL);
  try {
    const r = await asegurarPlataforma(pool, { nombre: args.get('nombre')!, email: args.get('email')!, ...(password ? { password } : {}) });
    if (!r.duenoCreado) {
      console.log('Ya existe un dueño de la plataforma: no se creó otro.');
      return;
    }
    console.log(`Dueño creado: ${r.duenoCreado.email}`);
    if (!password) console.log(`Contraseña temporal: ${r.duenoCreado.passwordTemporal}\nAnotala ahora: no se vuelve a mostrar.`);
    console.log('Al ingresar por primera vez, el sistema le pide elegir una contraseña propia.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
