import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import compression from 'compression';
import helmet from 'helmet';
import path from 'node:path';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import type { Pool } from './db/pool.js';
import { crearAutenticacion, requierePermiso, usuarioDe } from './middlewares/autenticacion.js';
import { servirFrontend } from './middlewares/frontend.js';
import { manejarErrores, rutaNoEncontrada } from './middlewares/errores.js';
import { noAutenticado } from './errores.js';
import { crearLimitadores, LIMITES_POR_DEFECTO, type ConfigLimites } from './middlewares/limitadores.js';
import { crearFabricaEmisor, type FabricaEmisor } from './modulos/facturacion/arca/fabrica.js';
import { crearRutasFacturacion, crearRutasFacturas } from './modulos/facturacion/facturacion.rutas.js';
import { ServicioFacturacion } from './modulos/facturacion/facturacion.servicio.js';
import { crearRutasPlataforma } from './modulos/plataforma/plataforma.rutas.js';
import { ServicioPlataforma } from './modulos/plataforma/plataforma.servicio.js';
import { crearRutasReportes } from './modulos/reportes/reportes.rutas.js';
import { ServicioReportes } from './modulos/reportes/reportes.servicio.js';
import { crearRutasComercios } from './modulos/comercios/comercios.rutas.js';
import { crearRutasPreventistas } from './modulos/preventistas/preventistas.rutas.js';
import { ServicioPreventistas } from './modulos/preventistas/preventistas.servicio.js';
import { ServicioComercios } from './modulos/comercios/comercios.servicio.js';
import { crearRutasZonas } from './modulos/zonas/zonas.rutas.js';
import { ServicioZonas } from './modulos/zonas/zonas.servicio.js';
import { ServicioGestionPedidos } from './modulos/pedidos/gestion.servicio.js';
import { crearRutasCobranzas, crearRutasMiCuenta, crearRutasPagos } from './modulos/cobranzas/cobranzas.rutas.js';
import { ServicioCobranzas } from './modulos/cobranzas/cobranzas.servicio.js';
import { crearRutasPedidos } from './modulos/pedidos/pedidos.rutas.js';
import { ServicioPedidos } from './modulos/pedidos/pedidos.servicio.js';
import { crearRutasCategorias } from './modulos/categorias/categorias.rutas.js';
import { ServicioCategorias } from './modulos/categorias/categorias.servicio.js';
import { servirImagenDeProducto } from './modulos/productos/imagenes.js';
import { crearRutasEtiquetas } from './modulos/etiquetas/etiquetas.rutas.js';
import { ServicioEtiquetas } from './modulos/etiquetas/etiquetas.servicio.js';
import { crearRutasCampanas, crearRutasPromociones } from './modulos/promociones/promociones.rutas.js';
import { ServicioPromociones } from './modulos/promociones/promociones.servicio.js';
import { crearRutasCatalogo, crearRutasProductos } from './modulos/productos/productos.rutas.js';
import { crearRutasSugerencias } from './modulos/sugerencias/sugerencias.rutas.js';
import { ServicioPedidoPorTexto } from './modulos/sugerencias/pedido-por-texto.servicio.js';
import { ServicioSugerencias } from './modulos/sugerencias/sugerencias.servicio.js';
import { crearInterpreteDesdeEntorno, type InterpretePedidos } from './servicios/interprete-de-pedidos.js';
import { crearClienteIADesdeEntorno, type ClienteIA } from './servicios/anthropic.js';
import { crearHerramientas } from './modulos/asistente/asistente.herramientas.js';
import { crearRutasAsistente } from './modulos/asistente/asistente.rutas.js';
import { ServicioAsistente } from './modulos/asistente/asistente.servicio.js';
import { ServicioLecturaDeEtiqueta } from './modulos/productos/lectura-de-etiqueta.servicio.js';
import { ServicioResumenDelDia } from './modulos/asistente/resumen-del-dia.servicio.js';
import { ServicioProductos } from './modulos/productos/productos.servicio.js';
import { crearRutasStock } from './modulos/stock/stock.rutas.js';
import { ServicioStock } from './modulos/stock/stock.servicio.js';
import { crearRutasAuth } from './modulos/auth/auth.rutas.js';
import { ServicioAuth } from './modulos/auth/auth.servicio.js';
import { crearRutasUsuarios } from './modulos/usuarios/usuarios.rutas.js';
import { ServicioUsuarios } from './modulos/usuarios/usuarios.servicio.js';
import { crearServicioTokens } from './seguridad/tokens.js';
import { ControlDeServicio } from './seguridad/servicio-activo.js';
import { crearRutasNotificaciones } from './modulos/notificaciones/notificaciones.rutas.js';
import { ServicioBandejaNotificaciones } from './modulos/notificaciones/notificaciones.servicio.js';
import { correoPorConsola, type ServicioCorreo } from './servicios/correo.js';
import { ServicioNotificaciones } from './servicios/notificaciones.js';
import { crearRutasReparto } from './modulos/reparto/reparto.rutas.js';
import { ServicioReparto } from './modulos/reparto/reparto.servicio.js';
import { crearGeocodificador, type Geocodificador } from './servicios/geocodificador.js';
import { pushNulo, type ServicioPush } from './servicios/push.js';
import { tiempoRealNulo, type TiempoReal } from './servicios/tiempo-real.js';

export interface DependenciasApp {
  pool: Pool;
  corsOrigin: string;
  /** Clave de firma de los tokens. Por defecto, JWT_SECRET. */
  jwtSecret?: string;
  ttlAccesoSegundos?: number;
  refreshTtlDias?: number;
  sesionMaxDias?: number;
  urlFrontend?: string;
  limites?: Partial<ConfigLimites>;
  correo?: ServicioCorreo;
  /** Notificaciones push. Por defecto, ninguna (la app funciona igual). */
  push?: ServicioPush;
  /** Avisos en tiempo real por Socket.IO; el servidor lo engancha al HTTP con `adjuntar`. */
  tiempoReal?: TiempoReal;
  /** Repartidor de avisos (campana, push y email). Por defecto se arma con el correo, el push y el tiempo real indicados. */
  notificaciones?: ServicioNotificaciones;
  /** Cómo se obtiene el emisor de facturas (ARCA real o simulado). Por defecto, según ARCA_MODO. */
  fabricaEmisor?: FabricaEmisor;
  /** Quien interpreta los pedidos escritos (Claude por la API de Anthropic). Por defecto, según ANTHROPIC_API_KEY; sin clave, la función no se ofrece. */
  interprete?: InterpretePedidos;
  /** Cliente de la API de Claude para el asistente de gestión. Por defecto, según ANTHROPIC_API_KEY; sin clave, el asistente no se ofrece. */
  clienteIA?: ClienteIA;
  /** Búsqueda de direcciones en el mapa. Por defecto, Google si hay clave configurada. */
  geocodificador?: Geocodificador;
  /** Clave de Google Maps para el navegador (se entrega a la aplicación). Por defecto, GOOGLE_MAPS_API_KEY. */
  claveMapas?: string | null;
  /** Carpeta de la aplicación web construida. Por defecto `frontend/dist`; `null` = no servirla (pruebas de la API). */
  directorioFrontend?: string | null;
  /** Carpeta de las imágenes subidas. Por defecto, UPLOADS_DIR. */
  directorioSubidas?: string;
  /** true detrás de un proxy inverso, para ver la IP real del cliente. */
  confiarEnProxy?: boolean;
}

export function crearApp(dep: DependenciasApp): Express {
  return crearAppConServicios(dep).app;
}

/** Igual que `crearApp`, pero devuelve también los servicios que usan las tareas programadas del servidor. */
export function crearAppConServicios(dep: DependenciasApp): { app: Express; plataforma: ServicioPlataforma } {
  const { pool, corsOrigin } = dep;
  const origenes = corsOrigin.split(',').map((o) => o.trim());

  const tokens = crearServicioTokens(dep.jwtSecret ?? env.JWT_SECRET, dep.ttlAccesoSegundos ?? env.ACCESS_TTL_MIN * 60);
  // Corta el acceso de las distribuidoras suspendidas o dadas de baja (también el de sus sesiones ya abiertas).
  const control = new ControlDeServicio(pool);
  const autenticacion = crearAutenticacion(tokens, control);
  const limitadores = crearLimitadores({ ...LIMITES_POR_DEFECTO, ...dep.limites });
  const tiempoReal = dep.tiempoReal ?? tiempoRealNulo;
  tiempoReal.configurar({
    verificar: async (token) => {
      const usuario = await tokens.verificarAcceso(token);
      if (!(await control.estaActiva(usuario.distribuidoraId))) throw noAutenticado();
      return usuario;
    },
    origenes,
  });
  const push = dep.push ?? pushNulo;
  const notificaciones =
    dep.notificaciones ?? new ServicioNotificaciones(pool, { correo: dep.correo ?? correoPorConsola, push, tiempoReal, urlFrontend: dep.urlFrontend ?? env.URL_FRONTEND });
  const servicioAuth = new ServicioAuth(pool, tokens, dep.correo ?? correoPorConsola, {
    refreshTtlDias: dep.refreshTtlDias ?? env.REFRESH_TTL_DIAS,
    sesionMaxDias: dep.sesionMaxDias ?? env.SESION_MAX_DIAS,
    urlFrontend: dep.urlFrontend ?? env.URL_FRONTEND,
  });
  const servicioUsuarios = new ServicioUsuarios(pool);
  const directorioSubidas = dep.directorioSubidas ?? env.UPLOADS_DIR;
  const servicioProductos = new ServicioProductos(pool);
  const servicioCategorias = new ServicioCategorias(pool);
  const servicioPromociones = new ServicioPromociones(pool);
  const servicioEtiquetas = new ServicioEtiquetas(pool);
  const servicioStock = new ServicioStock(pool, notificaciones);
  const geocodificador = dep.geocodificador ?? crearGeocodificador();
  const servicioComercios = new ServicioComercios(pool, geocodificador, notificaciones);
  const servicioZonas = new ServicioZonas(pool);
  const servicioPedidos = new ServicioPedidos(pool, notificaciones);
  const servicioCobranzas = new ServicioCobranzas(pool, notificaciones);
  const servicioGestionPedidos = new ServicioGestionPedidos(pool, servicioPedidos, notificaciones);
  const servicioFacturacion = new ServicioFacturacion(pool, dep.fabricaEmisor ?? crearFabricaEmisor(pool), notificaciones);
  const servicioPlataforma = new ServicioPlataforma(pool, control, tiempoReal, notificaciones);
  const servicioBandeja = new ServicioBandejaNotificaciones(pool, push);
  const servicioReparto = new ServicioReparto(pool, notificaciones, geocodificador);

  const app = express();
  app.disable('x-powered-by');
  if (dep.confiarEnProxy ?? env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          // Google Maps (mapas de comercios y reparto): sus scripts, imágenes (teselas del mapa) y consultas.
          'script-src': ["'self'", 'https://maps.googleapis.com', 'https://maps.gstatic.com'],
          // La aplicación se conecta a su propio servidor, incluido Socket.IO por WebSocket, y a Google Maps.
          'connect-src': ["'self'", 'ws:', 'wss:', 'https://maps.googleapis.com', 'https://*.googleapis.com', 'https://*.gstatic.com'],
          // Vista previa de imágenes y PDF descargados con la sesión, y las imágenes del mapa.
          'img-src': ["'self'", 'data:', 'blob:', 'https://maps.googleapis.com', 'https://maps.gstatic.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.ggpht.com', 'https://*.google.com'],
          'worker-src': ["'self'", 'blob:'],
          'manifest-src': ["'self'"],
        },
      },
    }),
  );
  app.use(compression());
  app.use(cors({ origin: origenes, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Estado del servicio y de la conexión con la base de datos.
  app.get('/salud', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ estado: 'ok', baseDeDatos: 'ok' });
    } catch (error) {
      logger.error({ err: error }, 'Falló la verificación de la base de datos');
      res.status(503).json({ estado: 'degradado', baseDeDatos: 'error' });
    }
  });

  // Imágenes de productos: se guardan en la base (persisten entre despliegues). Nombres aleatorios, solo lectura, sin que
  // el navegador las interprete como otro tipo. Lo que no esté en la base pasa a la carpeta de archivos de versiones anteriores.
  app.get('/uploads/productos/:nombre', servirImagenDeProducto(pool));
  app.use(
    '/uploads',
    express.static(directorioSubidas, {
      index: false,
      dotfiles: 'deny',
      maxAge: '30d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );

  app.use('/api', limitadores.api);
  app.use('/api/auth', crearRutasAuth({ servicio: servicioAuth, autenticacion, limitadores, origenesPermitidos: origenes }));
  app.use('/api/usuarios', crearRutasUsuarios(servicioUsuarios, autenticacion));
  app.use('/api/categorias', crearRutasCategorias(servicioCategorias, autenticacion));
  const clienteIA = dep.clienteIA ?? crearClienteIADesdeEntorno();
  app.use('/api/productos', crearRutasProductos(servicioProductos, autenticacion, new ServicioLecturaDeEtiqueta(pool, clienteIA)));
  app.use('/api/sugerencias', crearRutasSugerencias(new ServicioSugerencias(pool, servicioProductos), new ServicioPedidoPorTexto(pool, servicioProductos, dep.interprete ?? crearInterpreteDesdeEntorno()), autenticacion));
  app.use('/api/catalogo/campanas', crearRutasCampanas(servicioPromociones, autenticacion));
  app.use('/api/catalogo', crearRutasCatalogo(servicioProductos, autenticacion));
  app.use('/api/etiquetas', crearRutasEtiquetas(servicioEtiquetas, autenticacion));
  app.use('/api/promociones', crearRutasPromociones(servicioPromociones, autenticacion));
  app.use('/api/stock', crearRutasStock(servicioStock, autenticacion));
  app.use('/api/comercios', crearRutasComercios(servicioComercios, autenticacion));
  app.use('/api/preventistas', crearRutasPreventistas(new ServicioPreventistas(pool), autenticacion));
  // El comercio consulta su propia zona y cuenta (no puede ver los de otros).
  app.get('/api/mi-comercio', autenticacion.autenticar, requierePermiso('cuenta:ver_propia'), async (req, res) => {
    res.json(await servicioComercios.miComercio(usuarioDe(req)));
  });
  app.use('/api/zonas', crearRutasZonas(servicioZonas, autenticacion));
  app.use('/api/reparto', crearRutasReparto(servicioReparto, autenticacion));
  // Clave de Google Maps para mostrar mapas en el navegador (se restringe por dirección web en Google Cloud).
  app.get('/api/config/mapas', autenticacion.autenticar, (_req, res) => {
    res.json({ claveGoogleMaps: dep.claveMapas !== undefined ? dep.claveMapas : (env.GOOGLE_MAPS_API_KEY ?? null) });
  });
  app.use('/api/pedidos', crearRutasPedidos(servicioPedidos, servicioGestionPedidos, servicioFacturacion, autenticacion));

  const servicioReportes = new ServicioReportes(pool);
  app.use('/api/reportes', crearRutasReportes(servicioReportes, pool, autenticacion));
  const herramientasAsistente = crearHerramientas({ pool, reportes: servicioReportes, cobranzas: servicioCobranzas, stock: servicioStock, gestion: servicioGestionPedidos });
  app.use('/api/asistente', crearRutasAsistente(new ServicioAsistente(pool, clienteIA, herramientasAsistente), new ServicioResumenDelDia(pool, clienteIA, herramientasAsistente), autenticacion));
  app.use('/api/facturacion', crearRutasFacturacion(servicioFacturacion, autenticacion));
  app.use('/api/facturas', crearRutasFacturas(servicioFacturacion, autenticacion));
  app.use('/api/notificaciones', crearRutasNotificaciones(servicioBandeja, autenticacion));
  app.use('/api/cobranzas', crearRutasCobranzas(servicioCobranzas, autenticacion));
  app.use('/api/pagos', crearRutasPagos(servicioCobranzas, autenticacion));
  app.use('/api/plataforma', crearRutasPlataforma(servicioPlataforma, autenticacion));
  // La distribuidora ve el estado de su propio servicio y sus cuotas (solo el administrador).
  app.get('/api/suscripcion', autenticacion.autenticar, requierePermiso('usuarios:gestionar'), async (req, res) => {
    res.json(await servicioPlataforma.suscripcionDe(usuarioDe(req).distribuidoraId));
  });
  app.use('/api/mi-cuenta', crearRutasMiCuenta(servicioCobranzas, autenticacion));

  // La aplicación web (PWA) se sirve desde acá cuando está construida; en desarrollo la sirve Vite.
  if (dep.directorioFrontend !== null) servirFrontend(app, dep.directorioFrontend ?? path.resolve(import.meta.dirname, '../../frontend/dist'));

  app.use(rutaNoEncontrada);
  app.use(manejarErrores);
  return { app, plataforma: servicioPlataforma };
}
