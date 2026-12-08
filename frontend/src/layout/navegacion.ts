import type { Perfil, Permiso, Rol } from '../api/auth';
import type { NombreIcono } from '../componentes/Icono';

export interface Seccion {
  ruta: string;
  etiqueta: string;
  /** Nombre alternativo según el rol (por ejemplo, "Mis pedidos" para el comercio). */
  etiquetaPorRol?: Partial<Record<Rol, string>>;
  icono: NombreIcono;
  /** Alcanza con tener uno de estos permisos. Vacío = cualquier usuario autenticado. */
  permisos: readonly Permiso[];
  /** Si se indica, la sección es solo para estos roles (aunque otro rol tenga el permiso). */
  roles?: readonly Rol[];
  descripcion: string;
}

/** Secciones principales del menú. El orden es el del mockup. */
export const SECCIONES: readonly Seccion[] = [
  { ruta: '/', etiqueta: 'Resumen', etiquetaPorRol: { comercio: 'Inicio' }, icono: 'panel', permisos: [], descripcion: 'Resumen de la actividad.' },
  {
    ruta: '/pedidos',
    etiqueta: 'Pedidos',
    etiquetaPorRol: { comercio: 'Mis pedidos', repartidor: 'Entregas' },
    icono: 'pedidos',
    permisos: ['pedidos:ver_todos', 'pedidos:ver_cartera', 'pedidos:ver_propios'],
    descripcion: 'Pedidos recibidos, su estado y la fecha de entrega.',
  },
  { ruta: '/comercios', etiqueta: 'Comercios', etiquetaPorRol: { preventista: 'Mi cartera' }, icono: 'comercios', permisos: ['comercios:ver'], descripcion: 'Comercios clientes, zonas de reparto y límites de crédito.' },
  {
    ruta: '/catalogo',
    etiqueta: 'Catálogo y precios',
    etiquetaPorRol: { comercio: 'Catálogo' },
    icono: 'catalogo',
    permisos: ['productos:ver'],
    descripcion: 'Productos, categorías y precios.',
  },
  {
    ruta: '/ofertas',
    etiqueta: 'Ofertas',
    icono: 'oferta',
    permisos: ['productos:ver'],
    roles: ['comercio'],
    descripcion: 'Productos con precio especial por tiempo limitado.',
  },
  {
    ruta: '/promociones',
    etiqueta: 'Promociones',
    icono: 'oferta',
    permisos: ['productos:gestionar'],
    descripcion: 'Ofertas: productos con precio especial por unos días.',
  },
  { ruta: '/stock', etiqueta: 'Stock', icono: 'stock', permisos: ['stock:gestionar'], descripcion: 'Movimientos de stock y alertas de stock mínimo.' },
  { ruta: '/reparto', etiqueta: 'Reparto', icono: 'reparto', permisos: ['pedidos:entregar'], descripcion: 'Zonas, días de entrega y hoja de ruta.' },
  {
    ruta: '/cobranzas',
    etiqueta: 'Cobranzas',
    icono: 'cobranzas',
    permisos: ['pagos:registrar', 'cuenta:ver_todas'],
    roles: ['admin', 'administrativo', 'vendedor', 'repartidor'],
    descripcion: 'Pagos, cuenta corriente y deudas vencidas.',
  },
  { ruta: '/cuenta', etiqueta: 'Mi cuenta', icono: 'cobranzas', permisos: ['cuenta:ver_propia'], roles: ['comercio'], descripcion: 'Saldo, pagos y facturas.' },
  { ruta: '/facturacion', etiqueta: 'Facturación', icono: 'facturacion', permisos: ['facturas:ver_todas'], descripcion: 'Facturas electrónicas emitidas con ARCA.' },
  { ruta: '/reportes', etiqueta: 'Reportes', icono: 'reportes', permisos: ['reportes:ver'], descripcion: 'Ventas por período, producto, comercio y zona.' },
  { ruta: '/asistente', etiqueta: 'Asistente', icono: 'chispa', permisos: ['reportes:ver'], roles: ['admin', 'administrativo', 'vendedor'], descripcion: 'Preguntale a tus datos: ventas, cobranzas, stock y comercios.' },
  // Panel del dueño de SurtidoAPP (solo el rol dueño tiene este permiso).
  { ruta: '/distribuidoras', etiqueta: 'Distribuidoras', icono: 'comercios', permisos: ['plataforma:gestionar'], descripcion: 'Distribuidoras clientes, estado del servicio y cumplimiento de pagos.' },
  { ruta: '/cobros-servicio', etiqueta: 'Cobros del servicio', icono: 'cobranzas', permisos: ['plataforma:gestionar'], descripcion: 'Cuotas mensuales que pagan las distribuidoras.' },
  { ruta: '/planes', etiqueta: 'Planes', icono: 'catalogo', permisos: ['plataforma:gestionar'], descripcion: 'Planes y precios del servicio.' },
];

/** Secciones de pie de menú, disponibles para todos. */
export const SECCIONES_SECUNDARIAS: readonly Seccion[] = [
  { ruta: '/suscripcion', etiqueta: 'Mi suscripción', icono: 'cobranzas', permisos: ['usuarios:gestionar'], descripcion: 'Plan, cuotas y vencimientos del servicio.' },
  { ruta: '/usuarios', etiqueta: 'Usuarios', icono: 'usuarios', permisos: ['usuarios:gestionar'], descripcion: 'Quién puede ingresar al sistema y con qué rol.' },
  { ruta: '/configuracion', etiqueta: 'Configuración', icono: 'configuracion', permisos: [], descripcion: 'Tu cuenta y tu contraseña.' },
  { ruta: '/ayuda', etiqueta: 'Ayuda', icono: 'ayuda', permisos: [], descripcion: 'Ayuda y contacto.' },
];

export function etiquetaDe(seccion: Seccion, rol: Rol): string {
  return seccion.etiquetaPorRol?.[rol] ?? seccion.etiqueta;
}

/** Secciones que puede ver el usuario según su rol y permisos. */
export function seccionesVisibles(secciones: readonly Seccion[], perfil: Perfil): Seccion[] {
  const permisos = new Set(perfil.permisos);
  return secciones.filter(
    (s) =>
      (!s.roles || s.roles.includes(perfil.rol)) &&
      (s.permisos.length === 0 || s.permisos.some((p) => permisos.has(p))),
  );
}
