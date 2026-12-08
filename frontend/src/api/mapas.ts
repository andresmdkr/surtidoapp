import { pedir } from './cliente';
import type { ComercioDetalle } from './comercios';

export interface Punto {
  latitud: number;
  longitud: number;
}

export interface ComercioEnMapa {
  id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  zona: { id: number; nombre: string } | null;
  ubicacion: Punto & { origen: 'automatica' | 'manual' };
  /** Solo para quien puede ver cuentas. */
  deudaVencida?: boolean;
}

export interface MapaDeComercios {
  salida: Punto | null;
  /** Domicilio comercial de la distribuidora (con el que se ubica el depósito). */
  domicilio: string | null;
  /** Dirección propia del depósito (si es distinta del domicilio comercial). */
  domicilioDeposito: string | null;
  comercios: ComercioEnMapa[];
  sinUbicacion: number;
  /** Cuáles son (hasta 100): `conDireccion` dice si falta la dirección o no se la encontró en el mapa. */
  sinUbicar: { id: number; nombre: string; conDireccion: boolean }[];
}

export interface ParadaDeReparto {
  pedidoId: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  /** Fecha de entrega prometida (null = a coordinar). */
  fechaEntrega: string | null;
  orden: number | null;
  salioAReparto: boolean;
  /** ¿El recorrido en el que va está en pausa? */
  pausada: boolean;
  comercio: { id: number; nombre: string; direccion: string | null; telefono: string | null; zona: string | null; ubicacion: Punto | null };
}

export interface RepartoDelDia {
  fecha: string;
  salida: Punto | null;
  iniciado: boolean;
  /** ¿Todos los pedidos en camino están en pausa? */
  enPausa: boolean;
  paradas: ParadaDeReparto[];
}

export interface PedidoEnSeguimiento {
  pedidoId: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  orden: number | null;
  fechaEntrega: string | null;
  comercio: { id: number; nombre: string; zona: string | null; direccion: string | null };
}

export interface RecorridoDeRepartidor {
  repartidor: { id: number; nombre: string };
  estado: 'en_marcha' | 'en_pausa' | 'termino';
  entregados: number;
  total: number;
  proxima: { pedidoId: number; comercio: string } | null;
  pedidos: PedidoEnSeguimiento[];
}

export interface SeguimientoDelReparto {
  fecha: string;
  sinSalir: PedidoEnSeguimiento[];
  repartidores: RecorridoDeRepartidor[];
}

export const obtenerConfigMapas = (): Promise<{ claveGoogleMaps: string | null }> => pedir('/config/mapas');
export const obtenerMapaDeComercios = (): Promise<MapaDeComercios> => pedir('/comercios/mapa');
export const ubicarComercio = (id: number): Promise<ComercioDetalle> => pedir(`/comercios/${id}/ubicar`, { metodo: 'POST', cuerpo: {} });
export const fijarUbicacionDeComercio = (id: number, punto: Punto | null): Promise<ComercioDetalle> =>
  pedir(`/comercios/${id}`, { metodo: 'PATCH', cuerpo: punto ? { latitud: punto.latitud, longitud: punto.longitud } : { latitud: null, longitud: null } });
export const ubicarPendientes = (): Promise<{ ubicados: number; noEncontrados: number; sinDireccion: number; restantes: number }> =>
  pedir('/comercios/ubicar-pendientes', { metodo: 'POST', cuerpo: {} });

/** Quién reparte hoy, si está en marcha o en pausa, cuánto lleva y qué pedidos tiene (para quien coordina). */
export const obtenerSeguimientoDelReparto = (fecha: string): Promise<SeguimientoDelReparto> => pedir(`/reparto/seguimiento?fecha=${fecha}`);
export const obtenerRepartoDelDia = (fecha: string): Promise<RepartoDelDia> => pedir(`/reparto/dia?fecha=${fecha}`);
/** Arranca (o retoma) el recorrido con estos pedidos, en este orden: avisa a los comercios que van en camino. */
export const iniciarReparto = (pedidoIds: number[]): Promise<{ avisados: number }> => pedir('/reparto/iniciar', { metodo: 'POST', cuerpo: { pedidoIds } });
/** Pone el recorrido en pausa: mientras dura, entregar no avisa a la próxima parada. Se retoma con «iniciar». */
export const pausarReparto = (pedidoIds: number[]): Promise<{ pausados: number }> => pedir('/reparto/pausar', { metodo: 'POST', cuerpo: { pedidoIds } });
/** Termina el recorrido sin entregar lo que falta: esos pedidos vuelven a «por repartir» y se avisa a sus comercios. */
export const terminarReparto = (pedidoIds: number[]): Promise<{ detenidos: number }> => pedir('/reparto/terminar', { metodo: 'POST', cuerpo: { pedidoIds } });
/** Cambia el orden de las paradas de un recorrido en marcha (sin avisar a nadie). */
export const ordenarReparto = (pedidoIds: number[]): Promise<{ ordenados: number }> => pedir('/reparto/orden', { metodo: 'PUT', cuerpo: { pedidoIds } });
/** Saca un pedido del recorrido en marcha: vuelve a «por repartir» y se avisa a su comercio. */
export const quitarDelRecorrido = (pedidoId: number): Promise<{ quitados: number }> => pedir('/reparto/quitar', { metodo: 'POST', cuerpo: { pedidoId } });
export const fijarSalidaDelReparto = (punto: Punto): Promise<Punto> => pedir('/reparto/salida', { metodo: 'PUT', cuerpo: punto });
/** Sin dirección usa la guardada o el domicilio comercial; con dirección, la guarda como la del depósito; vacía, vuelve al domicilio comercial. */
export const ubicarSalidaDelReparto = (direccion?: string): Promise<Punto> => pedir('/reparto/salida/ubicar', { metodo: 'POST', cuerpo: direccion === undefined ? {} : { direccion } });

/** En qué punto del recorrido está un pedido, sin datos de las otras paradas: solo cuántas faltan antes. */
export interface SeguimientoDePedido {
  situacion: 'sin_reparto' | 'en_camino' | 'proximo' | 'en_pausa' | 'no_sale' | 'entregado';
  entregadas: number;
  paradasAntes: number;
  motivo: string | null;
}
export const obtenerSeguimientoDePedido = (pedidoId: number): Promise<SeguimientoDePedido> => pedir(`/reparto/pedido/${pedidoId}`);
