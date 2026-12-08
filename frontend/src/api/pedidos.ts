import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';
import type { Disponibilidad, UnidadVenta } from './catalogo';

export type EstadoPedido = 'pendiente' | 'revisar' | 'confirmado' | 'preparado' | 'entregado' | 'cancelado';

export const ETIQUETA_ESTADO: Record<EstadoPedido, string> = {
  pendiente: 'Pendiente de confirmación',
  revisar: 'En revisión',
  confirmado: 'Confirmado',
  preparado: 'Preparado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

/** Explicación para el comercio de qué significa cada estado. */
export const AYUDA_ESTADO: Record<EstadoPedido, string> = {
  pendiente: 'La distribuidora todavía no lo confirmó.',
  revisar: 'Hay algo para resolver antes de confirmarlo. La distribuidora se va a comunicar con vos.',
  confirmado: 'Está confirmado y lo estamos por preparar.',
  preparado: 'Está listo y sale en el próximo reparto.',
  entregado: 'Ya lo recibiste.',
  cancelado: 'Este pedido fue cancelado.',
};

export const ETIQUETA_MOTIVO: Record<string, string> = {
  sin_stock: 'Sin stock suficiente',
  limite_credito: 'Límite de crédito',
  precio_desactualizado: 'Precio desactualizado',
  deuda_vencida: 'Deuda vencida',
  otro: 'Otro motivo',
};

export interface PedidoResumen {
  id: number;
  numero: number;
  estado: EstadoPedido;
  fechaEntrega: string | null;
  total: string;
  cantidadLineas: number;
  creadoEn: string;
  comercio: { id: number; nombre: string; zona: string | null; direccion: string | null; telefono: string | null };
  /** Motivos de las incidencias abiertas. */
  motivos: string[];
  /** Quién lo cargó: el propio comercio o alguien de la distribuidora. */
  cargadoPor: { id: number; nombre: string; esComercio: boolean } | null;
  /** Solo en la lista del preventista: la comisión que le deja este pedido (null si no es suyo o no tiene porcentaje). */
  miComision?: ComisionDelPedido | null;
}

/** Comisión del preventista por un pedido: «ganada» si se entregó, «estimada» si sigue en curso, «sin_comision» si se canceló. */
export interface ComisionDelPedido {
  porcentaje: number;
  monto: string;
  situacion: 'ganada' | 'estimada' | 'sin_comision';
}

/** Cómo se lee la situación de una comisión, al lado del monto. */
export const SITUACION_COMISION: Record<ComisionDelPedido['situacion'], string> = {
  ganada: 'ganada',
  estimada: 'se cobra si se entrega',
  sin_comision: 'sin comisión: se canceló',
};

export interface LineaPedido {
  id: number;
  producto: { id: number; nombre: string; codigo: string | null; unidadVenta: UnidadVenta; unidadesPorBulto: number; imagenUrl: string | null };
  cantidad: number;
  precioUnitario: string;
  alicuotaIva: number;
  subtotal: string;
  /** Solo para el personal. */
  stockDisponible?: number;
  precioActual?: string;
}

export interface Incidencia {
  id: number;
  lineaId: number | null;
  motivo: string;
  detalle: string | null;
  cantidadFaltante: number | null;
  resuelta: boolean;
  creadoEn: string;
}

export interface CreditoPedido {
  saldo: string;
  vencido: string;
  limite: string | null;
  comprometido: string;
}

export interface PedidoDetalle extends PedidoResumen {
  observaciones: string | null;
  /** Excepciones de crédito que alguien ya autorizó para este pedido. */
  excepcionesAutorizadas?: string[];
  creadoPor: string | null;
  subtotalNeto: string;
  totalIva: string;
  lineas: LineaPedido[];
  historial: { estado: EstadoPedido; fecha: string; usuarioNombre: string | null; comentario: string | null }[];
  incidencias: Incidencia[];
  /** Solo para el personal: el preventista del pedido; la comisión, solo para él y para quien ve los reportes. */
  preventista?: { id: number; nombre: string; comision?: ComisionDelPedido | null } | null;
  /** Solo para el personal. */
  credito?: CreditoPedido;
  puedeCancelar: boolean;
}

export interface FiltrosPedidos {
  pagina?: number;
  limite?: number;
  /** Uno o varios estados separados por coma. */
  estado?: string;
  comercioId?: number | null;
  zonaId?: number | null;
  /** Fecha de entrega exacta (aaaa-mm-dd). */
  entrega?: string;
  buscar?: string;
}

export type MotivoAutorizable = 'limite_credito' | 'deuda_vencida';

export interface OpcionesConfirmar {
  ajustes?: { lineaId: number; cantidad: number }[];
  autorizar?: MotivoAutorizable[];
  actualizarPrecios?: boolean;
  comentario?: string | null;
}

export interface ResultadoConfirmacion {
  /** false si el pedido quedó (o sigue) en revisión. */
  confirmado: boolean;
  pedido: PedidoDetalle;
}

export type ContadoresPedidos = Record<'pendiente' | 'revisar' | 'confirmado' | 'preparado', number>;

export interface LineaParaRepetir {
  productoId: number;
  nombre: string;
  codigo: string | null;
  imagenUrl: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  cantidad: number;
  precio: string;
  alicuotaIva: number;
  disponibilidad: Disponibilidad;
}

export interface ParaRepetir {
  pedido: { id: number; numero: number; creadoEn: string } | null;
  lineas: LineaParaRepetir[];
  omitidos: string[];
}

export interface MiComercio {
  id: number;
  nombre: string;
  zona: { id: number; nombre: string; diasEntrega: number[]; proximaEntrega: string | null } | null;
  cuenta: { saldo: string; vencido: string; limiteCredito: string | null; creditoDisponible: string | null; excedido: boolean };
}

export interface DatosNuevoPedido {
  /** Solo cuando el personal (preventista o vendedor) carga el pedido a nombre de un comercio. */
  comercioId?: number;
  lineas: { productoId: number; cantidad: number; precioEsperado: string }[];
  observaciones: string | null;
  claveIdempotencia: string;
}

export const listarPedidos = (f: FiltrosPedidos): Promise<Pagina<PedidoResumen>> => pedir(`/pedidos${construirConsulta({ ...f })}`);
export const obtenerPedido = (id: number): Promise<PedidoDetalle> => pedir(`/pedidos/${id}`);
export const crearPedido = (datos: DatosNuevoPedido): Promise<PedidoDetalle> => pedir('/pedidos', { metodo: 'POST', cuerpo: datos });
/** Motivos para que el personal cancele un pedido, con el texto que le llega al comercio si no escribe uno propio. */
export const MOTIVOS_CANCELACION = [
  { codigo: 'sin_stock', etiqueta: 'Sin stock', texto: 'No tenemos stock de los productos pedidos.' },
  { codigo: 'limite_credito', etiqueta: 'Superó el límite de crédito', texto: 'El pedido supera tu límite de crédito.' },
  { codigo: 'deuda_vencida', etiqueta: 'Tiene deuda vencida', texto: 'Tenés una deuda vencida pendiente de pago.' },
  { codigo: 'duplicado', etiqueta: 'Pedido duplicado', texto: 'El pedido estaba duplicado.' },
  { codigo: 'fuera_de_zona', etiqueta: 'Fuera de zona o de día de reparto', texto: 'No llegamos a tu zona o al día de reparto elegido.' },
  { codigo: 'pedido_del_comercio', etiqueta: 'Lo pidió el comercio', texto: 'Lo cancelamos a pedido tuyo.' },
  { codigo: 'otro', etiqueta: 'Otro motivo', texto: 'Cancelamos el pedido.' },
] as const;
export type CodigoCancelacion = (typeof MOTIVOS_CANCELACION)[number]['codigo'];

export const cancelarPedido = (id: number, datos: { motivo: string | null; codigo?: CodigoCancelacion }): Promise<PedidoDetalle> => pedir(`/pedidos/${id}/cancelar`, { metodo: 'POST', cuerpo: datos });
export const confirmarPedido = (id: number, opciones: OpcionesConfirmar = {}): Promise<ResultadoConfirmacion> => pedir(`/pedidos/${id}/confirmar`, { metodo: 'POST', cuerpo: opciones });
export const prepararPedido = (id: number): Promise<PedidoDetalle> => pedir(`/pedidos/${id}/preparar`, { metodo: 'POST', cuerpo: {} });
/** El depósito cuenta lo que hay y avisa que no alcanza: se ajusta el stock y el pedido vuelve a revisión. */
export const avisarProblemaDeDeposito = (id: number, datos: { lineas: { lineaId: number; stockContado: number }[]; nota: string | null }): Promise<PedidoDetalle & { advertencias: string[] }> => pedir(`/pedidos/${id}/problema`, { metodo: 'POST', cuerpo: datos });
export const entregarPedido = (id: number): Promise<PedidoDetalle> => pedir(`/pedidos/${id}/entregar`, { metodo: 'POST', cuerpo: {} });
export const editarPedido = (id: number, datos: { fechaEntrega?: string | null; observaciones?: string | null }): Promise<PedidoDetalle> => pedir(`/pedidos/${id}`, { metodo: 'PATCH', cuerpo: datos });
export const contadoresPedidos = (): Promise<ContadoresPedidos> => pedir('/pedidos/contadores');
/** El último pedido para repetir: el del propio comercio o, para el personal, el del comercio indicado. */
export const ultimoParaRepetir = (comercioId?: number): Promise<ParaRepetir> => pedir(`/pedidos/ultimo/repetir${comercioId ? `?comercioId=${comercioId}` : ''}`);
export const paraRepetir = (id: number): Promise<ParaRepetir> => pedir(`/pedidos/${id}/repetir`);
export const obtenerMiComercio = (): Promise<MiComercio> => pedir('/mi-comercio');
