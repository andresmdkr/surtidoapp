import { env } from '../../config/env.js';
import { crearDistribuidora, type DatosDistribuidoraNueva } from '../nueva-distribuidora.js';
import { crearPool } from '../pool.js';

const AYUDA = `Da de alta una distribuidora nueva con su primer administrador.

Uso:
  npm run distribuidora:nueva -- --nombre "Distribuidora Sur" --admin-nombre "Ana Pérez" --admin-email ana@distribuidorasur.com [opciones]

Obligatorios:
  --nombre            Nombre de la distribuidora
  --admin-nombre      Nombre del administrador
  --admin-email       Email del administrador (único en todo el sistema)

Opcionales (se pueden completar después desde Facturación → Datos del emisor):
  --razon-social      Razón social
  --cuit              CUIT (con o sin guiones)
  --condicion-iva     responsable_inscripto | monotributo | exento
  --domicilio         Domicilio comercial
  --punto-venta       Punto de venta de ARCA (1 a 99999)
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
  const args = leerArgumentos(process.argv.slice(2));
  if (process.argv.includes('--ayuda') || process.argv.length <= 2) {
    console.log(AYUDA);
    return;
  }
  for (const obligatorio of ['nombre', 'admin-nombre', 'admin-email']) {
    if (!args.get(obligatorio)) throw new Error(`Falta --${obligatorio}\n\n${AYUDA}`);
  }
  const condicion = args.get('condicion-iva');
  if (condicion && !['responsable_inscripto', 'monotributo', 'exento'].includes(condicion)) throw new Error('--condicion-iva debe ser responsable_inscripto, monotributo o exento.');
  const datos: DatosDistribuidoraNueva = {
    nombre: args.get('nombre')!,
    razonSocial: args.get('razon-social') ?? null,
    cuit: args.get('cuit') ?? null,
    condicionIva: (condicion as DatosDistribuidoraNueva['condicionIva']) ?? null,
    domicilio: args.get('domicilio') ?? null,
    puntoVenta: args.get('punto-venta') ? Number(args.get('punto-venta')) : null,
    admin: { nombre: args.get('admin-nombre')!, email: args.get('admin-email')! },
  };

  const pool = crearPool(env.DATABASE_URL);
  try {
    const r = await crearDistribuidora(pool, datos);
    console.log(`Distribuidora "${datos.nombre}" creada (id ${r.distribuidoraId}).\n`);
    console.log('Primer administrador:');
    console.log(`  Email:                 ${r.adminEmail}`);
    console.log(`  Contraseña temporal:   ${r.passwordTemporal}`);
    console.log('\nAnotá la contraseña ahora: no se vuelve a mostrar. Al ingresar por primera vez el sistema le pide elegir una propia.');
    console.log('Desde la aplicación, ese administrador carga sus zonas, productos, comercios y usuarios.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
