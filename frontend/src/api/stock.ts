import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type TipoMovimiento = 'ingreso' | 'egreso_pedido' | 'ajuste' | 'devolucion';

export interface AlertaStock {
  id: number;
  codigo: string | null;
  nombre: string;
  categoriaNombre: string | null;
  stock: number;
  stockReservado: number;
  stockMinimo: number;
  /** Unidad en la que se cuenta el stock de este producto (caja, pack…). */
  unidadVenta: string;
  unidadesPorBulto: number;
  faltante: number;
  sinStock: boolean;
  /** Unidades de venta que salen por día (promedio de los últimos 30 días). */
  ventaDiaria: number;
  /** Días que alcanza lo disponible al ritmo actual (null si no hubo ventas). */
  diasDeStock: number | null;
  /** Cuánto conviene pedir para cubrir 14 días de venta, en unidades de venta. */
  sugerido: number;
}

export type Rotacion = 'sin_ventas' | 'baja' | 'normal' | 'nuevo';
export type EstadoDeExistencia = 'todos' | 'sin_stock' | 'stock_bajo' | 'baja_rotacion' | 'sin_ventas';
export type OrdenDeExistencia = 'nombre' | 'stock' | 'valor' | 'rotacion';

/** Un producto con su stock, su ritmo de venta y su rotación (Stock → Existencias). */
export interface Existencia {
  id: number;
  codigo: string | null;
  nombre: string;
  categoriaId: number | null;
  categoriaNombre: string | null;
  stock: number;
  stockReservado: number;
  /** Lo que se puede vender hoy: stock menos lo reservado. */
  disponible: number;
  stockMinimo: number;
  unidadVenta: string;
  unidadesPorBulto: number;
  sinStock: boolean;
  bajoMinimo: boolean;
  /** Unidades de venta por día (promedio de los últimos 90 días, la misma ventana que la rotación). */
  ventaDiaria: number;
  /** Días que alcanza lo disponible al ritmo de los últimos 30 días (null si no hubo ventas). */
  diasDeStock: number | null;
  vendido90: number;
  rotacion: Rotacion;
  /** Días que alcanza lo disponible al ritmo de los últimos 90 días (null si no hubo ventas). */
  diasDeCobertura: number | null;
  /** Valor del stock a precio de venta, sin IVA. */
  valor: string;
}

export interface ResumenExistencias {
  productos: number;
  valorTotal: string;
  sinStock: number;
  stockBajo: number;
  /** Con stock y que rotan poco o nada: conviene pedir menos. */
  bajaRotacion: number;
  sinVentas: number;
  valorBajaRotacion: string;
}

export interface FiltrosExistencias {
  pagina?: number;
  limite?: number;
  buscar?: string;
  categoriaId?: number | null;
  estado?: EstadoDeExistencia;
  orden?: OrdenDeExistencia;
}

export interface Movimiento {
  id: number;
  fecha: string;
  tipo: TipoMovimiento;
  cantidad: number;
  stockResultante: number;
  motivo: string | null;
  producto: { id: number; nombre: string; codigo: string | null };
  usuarioNombre: string | null;
  pedidoNumero: number | null;
}

export interface FiltrosMovimientos {
  pagina?: number;
  limite?: number;
  buscar?: string;
  tipo?: TipoMovimiento | '';
  desde?: string;
  hasta?: string;
  productoId?: number;
}

export interface DatosMovimiento {
  productoId: number;
  tipo: 'ingreso' | 'ajuste' | 'devolucion';
  cantidad: number;
  motivo?: string;
}

export interface ResultadoMovimiento {
  movimientoId: number;
  productoId: number;
  stockAnterior: number;
  stockNuevo: number;
  bajoMinimo: boolean;
}

export interface ResultadoLote {
  resultados: (ResultadoMovimiento & { producto: { nombre: string; stockMinimo: number } })[];
  /** Productos de un ajuste cuyo stock ya coincidía con lo contado (no se tocaron). */
  sinCambios: { productoId: number; nombre: string }[];
}

export interface DatosLote {
  tipo: 'ingreso' | 'ajuste' | 'devolucion';
  motivo?: string;
  /** En un ingreso o devolución, `cantidad`; en un ajuste, `stockContado` (lo que hay realmente) o `cantidad` con signo (suma o resta). */
  lineas: { productoId: number; cantidad?: number; stockContado?: number }[];
}

export const listarAlertas = (): Promise<{ datos: AlertaStock[]; total: number }> => pedir('/stock/alertas');

export const listarExistencias = (f: FiltrosExistencias): Promise<Pagina<Existencia> & { resumen: ResumenExistencias }> => pedir(`/stock/existencias${construirConsulta({ ...f })}`);

export const listarMovimientos = (f: FiltrosMovimientos): Promise<Pagina<Movimiento>> => pedir(`/stock/movimientos${construirConsulta({ ...f })}`);

export const registrarMovimiento = (datos: DatosMovimiento): Promise<ResultadoMovimiento> =>
  pedir('/stock/movimientos', { metodo: 'POST', cuerpo: datos });

/** Registra varios productos en un solo movimiento: o se guardan todos o ninguno. */
export const registrarLote = (datos: DatosLote): Promise<ResultadoLote> => pedir('/stock/movimientos/lote', { metodo: 'POST', cuerpo: datos });

export const ETIQUETA_TIPO_MOVIMIENTO: Record<TipoMovimiento, string> = {
  ingreso: 'Ingreso',
  egreso_pedido: 'Entrega de pedido',
  ajuste: 'Ajuste',
  devolucion: 'Devolución',
};
