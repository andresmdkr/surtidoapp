import { env } from '../../config/env.js';
import { reiniciarConDemoDefinitiva } from '../demos/demo-definitiva.js';

const AYUDA = `BORRA TODO el contenido de la base de datos y deja la demostración DEFINITIVA:
  · el dueño de SurtidoAPP (se conserva el que ya existe, con su contraseña),
  · Distribuidora Marquez con 7 zonas reales del Gran San Juan (Capital, Rivadavia, Santa Lucía, Albardón, Rawson, Chimbas y Pocito),
  · 24 comercios que son comercios ficticios (nombre, dirección y ubicación del mapa abierto; contacto, teléfono, CUIT, deudas y ventas son FICTICIOS), cada uno con su usuario,
  · 42 productos reales con foto, etiquetas y precios mayoristas de referencia (IVA incluido),
  · tres meses de ventas ya entregadas y cobradas (con deudas en plazo y vencidas),
  · pedidos para entregar hoy en todas las zonas (para probar el reparto) y otros en cada estado del circuito,
  · un administrador, un administrativo, un vendedor, un depósito y un repartidor.

Uso:
  npm run db:demo-definitiva -- --confirmar [--password <contraseña de los usuarios de ejemplo>]
                                            [--dueno-nombre "Nombre" --dueno-email vos@ejemplo.com --dueno-password <10+ caracteres>]

La base que se borra es la de DATABASE_URL (variable de entorno o archivo .env). NO se puede deshacer:
hacé un respaldo antes (npm run db:respaldo) si hay algo que quieras conservar.
`;

function leer(argv: string[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const clave = argv[i];
    if (!clave?.startsWith('--')) throw new Error(`Argumento inválido «${clave ?? ''}».\n\n${AYUDA}`);
    const siguiente = argv[i + 1];
    if (clave === '--confirmar' || siguiente === undefined || siguiente.startsWith('--')) mapa.set(clave.slice(2), 'true');
    else {
      mapa.set(clave.slice(2), siguiente);
      i++;
    }
  }
  return mapa;
}

async function main(): Promise<void> {
  const args = leer(process.argv.slice(2));
  const url = new URL(env.DATABASE_URL);
  const destino = `${url.hostname}${url.pathname}`;
  if (!args.get('confirmar')) {
    console.log(AYUDA);
    console.log(`Base que se borraría: ${destino}\nSi es la correcta, repetí el comando agregando --confirmar.`);
    return;
  }
  const password = args.get('password') ?? env.PASSWORD_DE_EJEMPLO ?? (['localhost', '127.0.0.1'].includes(url.hostname) ? 'Marquez2026!' : undefined);
  if (!password) throw new Error('Indicá --password (o la variable PASSWORD_DE_EJEMPLO): es la contraseña de los usuarios de ejemplo.');
  const nombre = args.get('dueno-nombre');
  const email = args.get('dueno-email');
  const clave = args.get('dueno-password');
  console.log(`Borrando TODO en ${destino} y cargando la demostración definitiva (puede tardar un minuto)…`);
  const r = await reiniciarConDemoDefinitiva(env.DATABASE_URL, { password, ...(nombre && email && clave ? { dueno: { nombre, email, password: clave } } : {}) });
  console.log(`\nListo. Dueño de SurtidoAPP: ${r.dueno} (con la contraseña de siempre)`);
  console.log(`Distribuidora: ${r.distribuidora} · ${r.zonas} zonas · ${r.comercios} comercios · ${r.productos} productos (sin fotos) · ${r.entregados} ventas entregadas · ${r.pedidosParaRepartir} pedidos para repartir hoy · ${r.etiquetas} etiquetas · ${r.ofertas} ofertas`);
  for (const u of r.usuarios) console.log(`  ${u.rol.padEnd(15)} ${u.email}`);
  console.log('\nContraseña de los usuarios de ejemplo: la indicada en --password / PASSWORD_DE_EJEMPLO.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
