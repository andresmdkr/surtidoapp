/**
 * Control de acceso por rol (RBAC). Las rutas piden permisos, no roles: así se puede sumar un rol
 * nuevo (o cambiar lo que puede hacer uno) tocando solo esta tabla.
 */

export const ROLES = ['admin', 'administrativo', 'vendedor', 'preventista', 'deposito', 'repartidor', 'comercio', 'dueno'] as const;
export type Rol = (typeof ROLES)[number];

/** Roles que puede tener un usuario de una distribuidora cliente. `dueno` es el dueño de la aplicación y solo existe en la plataforma. */
export const ROLES_DE_DISTRIBUIDORA = ['admin', 'administrativo', 'vendedor', 'preventista', 'deposito', 'repartidor', 'comercio'] as const;

export const PERMISOS = [
  'usuarios:gestionar',
  'comercios:ver',
  'comercios:gestionar',
  'zonas:gestionar',
  'productos:ver',
  'productos:gestionar',
  'stock:gestionar',
  'pedidos:crear',
  'pedidos:ver_propios',
  'pedidos:ver_todos',
  /** Ver los pedidos de los comercios de la propia cartera (preventista). */
  'pedidos:ver_cartera',
  'pedidos:gestionar',
  /** Confirmar un pedido sin tocarlo: si pasa los controles queda confirmado; si no, queda a revisar. */
  'pedidos:confirmar',
  /** Autorizar excepciones de crédito (pasar el límite o confirmar con deuda vencida). */
  'pedidos:autorizar',
  /** Preparar un pedido confirmado y avisar un problema de stock (depósito). Confirmar, resolver revisiones y cancelar es `pedidos:gestionar`. */
  'pedidos:preparar',
  'pedidos:entregar',
  'pagos:registrar',
  'pagos:anular',
  'cuenta:ver_propia',
  'cuenta:ver_todas',
  'facturas:emitir',
  'facturas:ver_todas',
  'facturas:ver_propias',
  'reportes:ver',
  /** Administrar las distribuidoras clientes, sus planes y cobros. Exclusivo del dueño de la aplicación. */
  'plataforma:gestionar',
] as const;
export type Permiso = (typeof PERMISOS)[number];

const PERMISOS_POR_ROL: Record<Rol, readonly Permiso[]> = {
  // Acceso total a la distribuidora.
  // (el permiso de la plataforma es del dueño de la aplicación: un administrador de distribuidora nunca lo tiene)
  admin: PERMISOS.filter((p) => p !== 'plataforma:gestionar'),
  // Administración diaria: cobranzas, cuentas corrientes y facturación, y autoriza las excepciones de crédito de los pedidos. No toca usuarios, precios, stock ni zonas.
  administrativo: [
    'comercios:ver',
    'productos:ver',
    'pedidos:ver_todos',
    'pedidos:confirmar',
    'pedidos:autorizar',
    'pagos:registrar',
    'pagos:anular',
    'cuenta:ver_todas',
    'facturas:emitir',
    'facturas:ver_todas',
    'reportes:ver',
  ],
  // Atiende comercios y pedidos (y cobra si está de visita): resuelve stock y precios; no autoriza excepciones de crédito ni administra usuarios, precios o facturación.
  vendedor: [
    'comercios:ver',
    'productos:ver',
    'pedidos:crear',
    'pedidos:ver_todos',
    'pedidos:gestionar',
    'pedidos:confirmar',
    'pedidos:preparar',
    'pagos:registrar',
    'cuenta:ver_todas',
    'facturas:ver_todas',
    'reportes:ver',
  ],
  // Visita a los comercios de su cartera y les toma el pedido. Solo ve esos comercios (con su deuda) y sus pedidos: ver carteraDe().
  preventista: ['comercios:ver', 'productos:ver', 'pedidos:crear', 'pedidos:ver_cartera'],
  // Depósito: confirma los pedidos que pasan todos los controles (si no, quedan a revisar), los prepara, avisa si falta mercadería y controla el stock. No cancela, ajusta ni autoriza excepciones, ni ve cuentas o cobranzas.
  deposito: ['productos:ver', 'stock:gestionar', 'pedidos:ver_todos', 'pedidos:confirmar', 'pedidos:preparar'],
  // Entrega pedidos y cobra en la puerta del comercio.
  repartidor: ['comercios:ver', 'pedidos:ver_todos', 'pedidos:entregar', 'pagos:registrar'],
  // El kiosco: arma pedidos y mira lo suyo.
  // El dueño de SurtidoAPP administra a los clientes; no tiene acceso a los datos de negocio de ninguna distribuidora.
  dueno: ['plataforma:gestionar'],
  comercio: ['productos:ver', 'pedidos:crear', 'pedidos:ver_propios', 'cuenta:ver_propia', 'facturas:ver_propias'],
};

export function tienePermiso(rol: Rol, permiso: Permiso): boolean {
  return PERMISOS_POR_ROL[rol].includes(permiso);
}

export function permisosDe(rol: Rol): readonly Permiso[] {
  return PERMISOS_POR_ROL[rol];
}

/**
 * Cartera del preventista: si el usuario es preventista, devuelve su id y las consultas se limitan a los comercios
 * que tiene asignados (comercios.preventista_id). Para cualquier otro rol devuelve null (sin ese límite).
 */
export function carteraDe(actor: { rol: Rol; id: number }): number | null {
  return actor.rol === 'preventista' ? actor.id : null;
}
