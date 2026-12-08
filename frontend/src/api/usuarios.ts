import type { Rol } from './auth';
import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  comercioId: number | null;
  comercioNombre: string | null;
  /** Solo preventistas: comisión en porcentaje (null = sin cargar). */
  comisionPorcentaje: number | null;
  debeCambiarPassword: boolean;
  ultimoAccesoEn: string | null;
  creadoEn: string;
}

export interface FiltrosUsuarios {
  pagina?: number;
  limite?: number;
  buscar?: string;
  rol?: Rol | '';
  activo?: boolean | '';
  comercioId?: number | null;
}

export interface DatosUsuario {
  nombre: string;
  email: string;
  rol: Rol;
  comercioId?: number | null;
  comisionPorcentaje?: number | null;
}

export const listarUsuarios = (f: FiltrosUsuarios): Promise<Pagina<Usuario>> => pedir(`/usuarios${construirConsulta({ ...f })}`);

/** Crea la cuenta; el servidor devuelve la contraseña temporal UNA sola vez. */
export const crearUsuario = (datos: DatosUsuario): Promise<{ usuario: Usuario; passwordTemporal?: string }> => pedir('/usuarios', { metodo: 'POST', cuerpo: datos });

export const editarUsuario = (id: number, cambios: Partial<Pick<Usuario, 'nombre' | 'rol' | 'comercioId' | 'activo' | 'comisionPorcentaje'>>): Promise<Usuario> =>
  pedir(`/usuarios/${id}`, { metodo: 'PATCH', cuerpo: cambios });

export const restablecerPasswordDeUsuario = (id: number): Promise<{ passwordTemporal: string }> => pedir(`/usuarios/${id}/restablecer-password`, { metodo: 'POST' });

export const ETIQUETA_ROL_USUARIO: Record<Rol, string> = {
  admin: 'Administrador',
  administrativo: 'Administrativo',
  vendedor: 'Vendedor',
  preventista: 'Preventista',
  deposito: 'Depósito',
  repartidor: 'Repartidor',
  comercio: 'Comercio',
  dueno: 'Dueño de la plataforma',
};

/** Qué puede hacer cada rol, en una frase (se muestra al elegirlo). */
export const DESCRIPCION_ROL: Record<Rol, string> = {
  admin: 'Todo: usuarios, precios, comercios, zonas, stock, cobranzas, facturación y reportes.',
  administrativo: 'Cobranzas, cuentas corrientes, facturación y reportes. No cambia precios, stock ni usuarios.',
  vendedor: 'Atiende comercios, carga y confirma pedidos, y puede registrar cobros. No cambia precios ni usuarios.',
  preventista: 'Visita a los comercios de su cartera y les toma el pedido. Solo ve esos comercios, su deuda y sus pedidos.',
  deposito: 'Prepara los pedidos confirmados, avisa si falta mercadería y controla el stock. No confirma ni cancela pedidos, ni ve cuentas o cobranzas.',
  repartidor: 'Entrega los pedidos, arma el recorrido y cobra en la puerta. No ve saldos ni deudores.',
  comercio: 'Arma sus pedidos y ve lo suyo: pedidos, cuenta y facturas.',
  dueno: 'Administra las distribuidoras clientes de la plataforma.',
};
