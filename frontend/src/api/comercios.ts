import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type CondicionIva = 'responsable_inscripto' | 'monotributo' | 'exento' | 'consumidor_final';
export const CONDICIONES_IVA: readonly CondicionIva[] = ['responsable_inscripto', 'monotributo', 'exento', 'consumidor_final'];
export const ETIQUETA_CONDICION_IVA: Record<CondicionIva, string> = {
  responsable_inscripto: 'Responsable Inscripto',
  monotributo: 'Monotributo',
  exento: 'Exento',
  consumidor_final: 'Consumidor Final',
};

export interface Cuenta {
  /** Lo que el comercio debe hoy ("1250000.00"). */
  saldo: string;
  vencido: string;
  /** null = sin tope; "0.00" = solo contado. */
  limiteCredito: string | null;
  creditoDisponible: string | null;
  excedido: boolean;
}

export interface Comercio {
  id: number;
  nombre: string;
  razonSocial: string | null;
  cuit: string | null;
  condicionIva: CondicionIva;
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  contacto: string | null;
  zona: { id: number; nombre: string } | null;
  /** Preventista que atiende al comercio (null = sin asignar). */
  preventista: { id: number; nombre: string } | null;
  /** Dónde está en el mapa (null = sin ubicar). */
  ubicacion: { latitud: number; longitud: number; origen: 'automatica' | 'manual' } | null;
  activo: boolean;
  creadoEn: string;
  cuenta?: Cuenta;
}

export interface UsuarioDeComercio {
  id: number;
  nombre: string;
  email: string;
  activo: boolean;
  debeCambiarPassword: boolean;
  ultimoAccesoEn: string | null;
}

export interface ComercioDetalle extends Comercio {
  zonaDetalle: { id: number; nombre: string; diasEntrega: number[]; proximaEntrega: string | null } | null;
  estadisticas: { pedidosEntregados: number; totalComprado: string; ultimoPedido: string | null; ultimoPedidoId: number | null; pedidosAbiertos: number };
  usuarios?: UsuarioDeComercio[];
}

export interface FiltrosComercios {
  pagina?: number;
  limite?: number;
  buscar?: string;
  zonaId?: number | 'sin' | null;
  preventistaId?: number | 'sin' | null;
  estado?: 'activos' | 'inactivos' | 'todos';
  condicionIva?: CondicionIva | '';
  deuda?: 'con_saldo' | 'vencida' | '';
  orden?: 'nombre' | 'saldo' | 'vencido' | 'alta';
  direccion?: 'asc' | 'desc';
}

export interface DatosComercio {
  nombre: string;
  razonSocial: string | null;
  cuit: string | null;
  condicionIva: CondicionIva;
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  contacto: string | null;
  zonaId: number | null;
  preventistaId: number | null;
  /** null = sin tope; "0" = solo contado. */
  limiteCredito: string | null;
  activo?: boolean;
}

export const listarComercios = (f: FiltrosComercios): Promise<Pagina<Comercio>> => pedir(`/comercios${construirConsulta({ ...f })}`);
export const listarPreventistas = (): Promise<{ id: number; nombre: string; comercios: number }[]> => pedir('/comercios/preventistas');
/** Asigna (o quita, con null) el preventista de los comercios de una zona. */
export const asignarPreventistaDeZona = (datos: { zonaId: number; preventistaId: number | null; soloSinPreventista: boolean }): Promise<{ asignados: number; zona: string }> =>
  pedir('/comercios/asignar-zona', { metodo: 'POST', cuerpo: datos });
export const obtenerComercio = (id: number): Promise<ComercioDetalle> => pedir(`/comercios/${id}`);
export const crearComercio = (datos: DatosComercio): Promise<ComercioDetalle> => pedir('/comercios', { metodo: 'POST', cuerpo: datos });
export const editarComercio = (id: number, cambios: Partial<DatosComercio>): Promise<ComercioDetalle> =>
  pedir(`/comercios/${id}`, { metodo: 'PATCH', cuerpo: cambios });
