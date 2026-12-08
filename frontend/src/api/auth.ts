import { fijarTokenAcceso, pedir } from './cliente';

export type Rol = 'admin' | 'administrativo' | 'vendedor' | 'preventista' | 'deposito' | 'repartidor' | 'comercio' | 'dueno';

/** Mismos permisos que define el backend (backend/src/seguridad/permisos.ts). */
export type Permiso =
  | 'usuarios:gestionar'
  | 'comercios:ver'
  | 'comercios:gestionar'
  | 'zonas:gestionar'
  | 'productos:ver'
  | 'productos:gestionar'
  | 'stock:gestionar'
  | 'pedidos:crear'
  | 'pedidos:ver_propios'
  | 'pedidos:ver_todos'
  | 'pedidos:ver_cartera'
  | 'pedidos:gestionar'
  | 'pedidos:confirmar'
  | 'pedidos:autorizar'
  | 'pedidos:preparar'
  | 'pedidos:entregar'
  | 'pagos:registrar'
  | 'pagos:anular'
  | 'cuenta:ver_propia'
  | 'cuenta:ver_todas'
  | 'facturas:emitir'
  | 'facturas:ver_todas'
  | 'facturas:ver_propias'
  | 'reportes:ver'
  | 'plataforma:gestionar';

export interface Perfil {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  distribuidoraId: number;
  comercioId: number | null;
  debeCambiarPassword: boolean;
  distribuidora: { id: number; nombre: string };
  comercio: { id: number; nombre: string } | null;
  permisos: Permiso[];
}

interface RespuestaSesion {
  accessToken: string;
}

/** Inicia sesión y deja el token de acceso en memoria. */
export async function iniciarSesionApi(email: string, password: string): Promise<void> {
  const sesion = await pedir<RespuestaSesion>('/auth/login', {
    metodo: 'POST',
    cuerpo: { email, password },
    sinRenovar: true,
  });
  fijarTokenAcceso(sesion.accessToken);
}

export async function cerrarSesionApi(): Promise<void> {
  try {
    await pedir<void>('/auth/logout', { metodo: 'POST', sinRenovar: true });
  } finally {
    fijarTokenAcceso(null);
  }
}

export function obtenerPerfil(): Promise<Perfil> {
  return pedir<Perfil>('/auth/me');
}

export async function cambiarPasswordApi(passwordActual: string, passwordNueva: string): Promise<void> {
  const sesion = await pedir<RespuestaSesion>('/auth/cambiar-password', {
    metodo: 'POST',
    cuerpo: { passwordActual, passwordNueva },
  });
  // El servidor cierra las demás sesiones y abre una nueva: se reemplaza el token.
  fijarTokenAcceso(sesion.accessToken);
}

export function pedirEnlaceDeRecuperacion(email: string): Promise<{ mensaje: string }> {
  return pedir('/auth/olvide-password', { metodo: 'POST', cuerpo: { email }, sinRenovar: true });
}

export function restablecerPasswordApi(token: string, password: string): Promise<{ mensaje: string }> {
  return pedir('/auth/restablecer-password', { metodo: 'POST', cuerpo: { token, password }, sinRenovar: true });
}
