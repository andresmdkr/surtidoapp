import { crearAppConServicios } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { crearPool } from './db/pool.js';
import { migrar } from './db/migrar.js';
import { reiniciarConDemoDefinitiva } from './db/demos/demo-definitiva.js';
import { reinicioYaHecho, registrarReinicio } from './db/demos/demo-minima.js';
import { cargarEjemplosDeReparto } from './db/demos/ejemplos-reparto.js';
import { asegurarPlataforma } from './db/plataforma.js';
import { sembrar } from './db/seed/sembrar.js';
import { ServicioAvisosProgramados } from './servicios/avisos-programados.js';
import { crearServicioCorreo } from './servicios/correo.js';
import { ServicioNotificaciones } from './servicios/notificaciones.js';
import { crearPushDesdeEntorno } from './servicios/push.js';
import { crearTiempoReal } from './servicios/tiempo-real.js';

const pool = crearPool(env.DATABASE_URL);

// Reinicio pedido a propósito (una sola vez por valor de REINICIAR_DEMO_ID): vacía la base y deja la demostración definitiva.
if (env.REINICIAR_DEMO_ID && !(await reinicioYaHecho(env.DATABASE_URL, env.REINICIAR_DEMO_ID))) {
  if (!env.PASSWORD_DE_EJEMPLO) throw new Error('REINICIAR_DEMO_ID necesita PASSWORD_DE_EJEMPLO (la contraseña de los usuarios de ejemplo).');
  logger.warn({ id: env.REINICIAR_DEMO_ID }, 'Reinicio pedido: se BORRA toda la base y se carga la demostración definitiva');
  const resumen = await reiniciarConDemoDefinitiva(env.DATABASE_URL, {
    password: env.PASSWORD_DE_EJEMPLO,
    ...(env.DUENO_EMAIL && env.DUENO_PASSWORD_INICIAL ? { dueno: { nombre: env.DUENO_NOMBRE, email: env.DUENO_EMAIL, password: env.DUENO_PASSWORD_INICIAL } } : {}),
  });
  await registrarReinicio(env.DATABASE_URL, env.REINICIAR_DEMO_ID);
  logger.warn({ resumen }, 'Reinicio terminado');
}

// Preparación de la base al arrancar (servidor): migraciones y, si se pidió, datos de ejemplo en una base vacía.
if (env.MIGRAR_AL_ARRANCAR) {
  const aplicadas = await migrar(env.DATABASE_URL);
  logger.info({ aplicadas }, aplicadas.length > 0 ? 'Migraciones aplicadas' : 'La base ya está al día');
}
// Ejemplos de reparto pedidos a propósito (una sola vez por valor): se suman a lo que ya hay, después de las migraciones.
if (env.CARGAR_EJEMPLOS_DE_REPARTO_ID && !(await reinicioYaHecho(env.DATABASE_URL, env.CARGAR_EJEMPLOS_DE_REPARTO_ID))) {
  if (!env.PASSWORD_DE_EJEMPLO) throw new Error('CARGAR_EJEMPLOS_DE_REPARTO_ID necesita PASSWORD_DE_EJEMPLO (la contraseña de los comercios de ejemplo).');
  logger.info({ id: env.CARGAR_EJEMPLOS_DE_REPARTO_ID }, 'Cargando los ejemplos de reparto…');
  try {
    const resumen = await cargarEjemplosDeReparto(env.DATABASE_URL, env.PASSWORD_DE_EJEMPLO);
    await registrarReinicio(env.DATABASE_URL, env.CARGAR_EJEMPLOS_DE_REPARTO_ID);
    logger.info({ resumen }, 'Ejemplos de reparto cargados');
  } catch (error) {
    // Un problema con los ejemplos no impide arrancar el servicio.
    logger.error({ err: error }, 'No se pudieron cargar los ejemplos de reparto');
  }
}

if (env.DATOS_DE_EJEMPLO) {
  const { rows } = await pool.query('SELECT 1 FROM distribuidoras WHERE NOT es_plataforma LIMIT 1');
  if (rows.length === 0) {
    if (!env.PASSWORD_DE_EJEMPLO) throw new Error('DATOS_DE_EJEMPLO=true necesita PASSWORD_DE_EJEMPLO (la contraseña de los usuarios de ejemplo).');
    logger.info('Base vacía: cargando los datos de ejemplo…');
    const resumen = await sembrar(pool, { password: env.PASSWORD_DE_EJEMPLO });
    logger.info({ resumen }, 'Datos de ejemplo cargados');
  }
}

if (env.DUENO_EMAIL) {
  const r = await asegurarPlataforma(pool, { nombre: env.DUENO_NOMBRE, email: env.DUENO_EMAIL, ...(env.DUENO_PASSWORD_INICIAL ? { password: env.DUENO_PASSWORD_INICIAL } : {}) });
  if (r.duenoCreado) {
    logger.info({ email: r.duenoCreado.email }, 'Dueño de la plataforma creado: debe cambiar la contraseña al ingresar');
    if (!env.DUENO_PASSWORD_INICIAL) logger.warn(`Contraseña temporal del dueño (se muestra una sola vez): ${r.duenoCreado.passwordTemporal}`);
  }
}

const correo = crearServicioCorreo();
const push = crearPushDesdeEntorno();
const tiempoReal = crearTiempoReal();
const notificaciones = new ServicioNotificaciones(pool, { correo, push, tiempoReal, urlFrontend: env.URL_FRONTEND });
const { app, plataforma } = crearAppConServicios({ pool, corsOrigin: env.CORS_ORIGIN, correo, push, tiempoReal, notificaciones });

const servidor = app.listen(env.PORT, () => {
  logger.info(`SurtidoAPP · escuchando en http://localhost:${env.PORT}`);
  if (env.BREVO_API_KEY) logger.info(`Correo por Brevo, remitente ${env.BREVO_REMITENTE ?? '?'}`);
  else if (!env.SMTP_HOST) logger.warn('Sin BREVO_API_KEY ni SMTP_HOST: los emails se escriben en el log, no se envían');
  if (!push.disponible) logger.warn('Sin claves VAPID: las notificaciones push están desactivadas (npm run vapid)');
  if (env.ARCA_MODO === 'simulado') logger.warn('ARCA en modo simulado: las facturas no tienen validez fiscal');
});
tiempoReal.adjuntar(servidor);

const avisos = new ServicioAvisosProgramados(pool, notificaciones, plataforma);
avisos.iniciar();

/** Cierre ordenado: termina los envíos en curso, corta el tiempo real, deja de aceptar peticiones y cierra la base. */
function cerrar(senal: string): void {
  logger.info(`${senal} recibida: cerrando el servidor`);
  avisos.detener();
  // Si algo se demora, no se queda colgado: a los 10 segundos se sale igual.
  setTimeout(() => process.exit(1), 10_000).unref();
  void notificaciones
    .esperarEnvios()
    .then(() => tiempoReal.cerrar())
    .finally(() => {
      servidor.close(() => {
        pool.end().finally(() => process.exit(0));
      });
    });
}

process.on('SIGINT', () => cerrar('SIGINT'));
process.on('SIGTERM', () => cerrar('SIGTERM'));
