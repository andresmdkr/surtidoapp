// Respaldo y restauración de la base de datos con las herramientas oficiales de PostgreSQL.
//
//   npm run db:respaldo                      → crea respaldos/AAAA-MM-DD_HHMMSS.dump y conserva los últimos 14
//   npm run db:respaldo -- --conservar=30    → conserva los últimos 30
//   npm run db:restaurar -- archivo.dump --confirmar
//                                            → REEMPLAZA el contenido de la base por el del respaldo
//
// Usa DATABASE_URL del archivo .env. La contraseña se pasa por variable de entorno, no por la línea de comandos.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
config({ path: path.join(raiz, '.env') });

const urlBase = process.env.DATABASE_URL;
if (!urlBase) {
  console.error('Falta DATABASE_URL en el archivo .env');
  process.exit(1);
}
const url = new URL(urlBase);
const base = decodeURIComponent(url.pathname.slice(1));

/** Busca pg_dump / pg_restore: variable PG_BIN, el PATH o la instalación habitual de Windows. */
function herramienta(nombre) {
  const exe = process.platform === 'win32' ? `${nombre}.exe` : nombre;
  const candidatos = [];
  if (process.env.PG_BIN) candidatos.push(path.join(process.env.PG_BIN, exe));
  const prueba = spawnSync(exe, ['--version'], { encoding: 'utf8' });
  if (!prueba.error) return exe;
  if (process.platform === 'win32') {
    const dir = 'C:/Program Files/PostgreSQL';
    if (existsSync(dir)) for (const v of readdirSync(dir).sort().reverse()) candidatos.push(path.join(dir, v, 'bin', exe));
  }
  const encontrado = candidatos.find((c) => existsSync(c));
  if (!encontrado) {
    console.error(`No se encontró ${exe}. Instalá las herramientas de PostgreSQL o definí PG_BIN con la carpeta bin.`);
    process.exit(1);
  }
  return encontrado;
}

const conexion = ['-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), '-d', base];
const entorno = { ...process.env, PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: url.searchParams.get('sslmode') ?? process.env.PGSSLMODE ?? 'prefer' };
const argumentos = process.argv.slice(2);
const modo = path.basename(process.argv[1]).includes('restaurar') ? 'restaurar' : (argumentos.includes('--restaurar') ? 'restaurar' : 'respaldar');

function respaldar() {
  const carpeta = path.join(raiz, 'respaldos');
  mkdirSync(carpeta, { recursive: true });
  const sello = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  const destino = path.join(carpeta, `${sello}.dump`);
  // Formato "custom": comprimido y permite restaurar partes o todo con pg_restore.
  const r = spawnSync(herramienta('pg_dump'), [...conexion, '-Fc', '--no-owner', '-f', destino], { env: entorno, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('El respaldo falló.');
    process.exit(r.status ?? 1);
  }
  const mb = (statSync(destino).size / 1024 / 1024).toFixed(2);
  console.log(`Respaldo creado: ${path.relative(raiz, destino)} (${mb} MB)`);

  const conservar = Number((argumentos.find((a) => a.startsWith('--conservar=')) ?? '--conservar=14').split('=')[1]);
  const viejos = readdirSync(carpeta).filter((f) => f.endsWith('.dump')).sort().reverse().slice(conservar);
  for (const f of viejos) unlinkSync(path.join(carpeta, f));
  if (viejos.length > 0) console.log(`Se borraron ${viejos.length} respaldos antiguos (se conservan los últimos ${conservar}).`);
}

function restaurar() {
  const archivo = argumentos.find((a) => !a.startsWith('--'));
  if (!archivo) {
    console.error('Indicá el archivo: npm run db:restaurar -- respaldos/AAAAMMDD_HHMMSS.dump --confirmar');
    process.exit(1);
  }
  if (!existsSync(archivo)) {
    console.error(`No existe el archivo ${archivo}`);
    process.exit(1);
  }
  if (!argumentos.includes('--confirmar')) {
    console.error(`Esto REEMPLAZA todo el contenido de la base "${base}" por el del respaldo.\nSi estás seguro, repetí el comando agregando --confirmar`);
    process.exit(1);
  }
  const r = spawnSync(herramienta('pg_restore'), [...conexion, '--clean', '--if-exists', '--no-owner', '--exit-on-error', archivo], { env: entorno, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('La restauración falló: revisá el mensaje de arriba.');
    process.exit(r.status ?? 1);
  }
  console.log(`Base "${base}" restaurada desde ${archivo}`);
}

if (modo === 'restaurar') restaurar();
else respaldar();
