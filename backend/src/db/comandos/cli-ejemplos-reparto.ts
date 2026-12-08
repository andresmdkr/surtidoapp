import { env } from '../../config/env.js';
import { cargarEjemplosDeReparto } from '../demos/ejemplos-reparto.js';

const AYUDA = `SUMA (no borra nada) comercios y pedidos de ejemplo para ver cómo se ve el reparto:
varios pedidos preparados para hoy repartidos por San Juan, uno atrasado, uno de un comercio sin ubicar,
uno ya entregado y otros pendientes o confirmados. Hace falta la demostración (npm run db:demo-minima).

Uso:  npm run db:ejemplos-reparto [-- --password <contraseña de los comercios de ejemplo>]
Se puede repetir: los comercios no se duplican, pero se suman pedidos nuevos cada vez.
`;

const args = process.argv.slice(2);
if (args.includes('--ayuda')) {
  console.log(AYUDA);
  process.exit(0);
}
const url = new URL(env.DATABASE_URL);
const i = args.indexOf('--password');
const password = (i >= 0 ? args[i + 1] : undefined) ?? env.PASSWORD_DE_EJEMPLO ?? (['localhost', '127.0.0.1'].includes(url.hostname) ? 'Marquez2026!' : undefined);
if (!password) {
  console.error('Indicá --password (o la variable PASSWORD_DE_EJEMPLO): es la contraseña de los comercios de ejemplo.');
  process.exit(1);
}
console.log(`Cargando ejemplos de reparto en ${url.hostname}${url.pathname}…`);
cargarEjemplosDeReparto(env.DATABASE_URL, password)
  .then((r) => {
    console.log(`Listo: ${r.comercios} comercios de ejemplo. Pedidos creados por estado:`, r.pedidos);
    console.log('Entrá como repartidor@marquez.test (o admin@marquez.test) y mirá Entregas y Comercios → Mapa.');
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
