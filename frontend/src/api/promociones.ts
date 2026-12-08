import { pedir } from './cliente';
import type { UnidadVenta } from './catalogo';

/**
 * vigente: rige hoy · programada: todavía no empezó · vencida: ya terminó · pausada: la apagó el administrador ·
 * sin_efecto: el precio normal bajó por debajo del de oferta.
 */
export type EstadoPromocion = 'vigente' | 'programada' | 'vencida' | 'pausada' | 'sin_efecto';

export interface Promocion {
  id: number;
  productoId: number;
  producto: { nombre: string; codigo: string | null; imagenUrl: string | null; unidadVenta: UnidadVenta; unidadesPorBulto: number };
  /** Precio normal de hoy (IVA incluido). */
  precioNormal: string;
  precioPromocional: string;
  /** Porcentaje de descuento, redondeado. */
  descuento: number;
  /** 'aaaa-mm-dd' */
  desde: string;
  hasta: string;
  activa: boolean;
  estado: EstadoPromocion;
  /** Las ofertas cargadas juntas (varios productos con el mismo descuento) comparten lote y, si se lo puso, título. */
  lote: string | null;
  titulo: string | null;
  /** El afiche de la promoción (lo que ve el comercio en su inicio). */
  imagenUrl: string | null;
}

export interface DatosPromocion {
  productoId: number;
  /** Nombre con el que el comercio ve la oferta (si no, el del producto). */
  titulo?: string | null;
  precioPromocional: string;
  desde: string;
  hasta: string;
}

export const ETIQUETA_ESTADO_PROMOCION: Record<EstadoPromocion, string> = {
  vigente: 'Vigente',
  programada: 'Programada',
  vencida: 'Terminó',
  pausada: 'Pausada',
  sin_efecto: 'Sin efecto',
};

export const listarPromociones = (): Promise<Promocion[]> => pedir('/promociones');
export const crearPromocion = (datos: DatosPromocion): Promise<Promocion> => pedir('/promociones', { metodo: 'POST', cuerpo: datos });
export const editarPromocion = (id: number, cambios: Partial<Omit<DatosPromocion, 'productoId'>> & { activa?: boolean }): Promise<Promocion> =>
  pedir(`/promociones/${id}`, { metodo: 'PATCH', cuerpo: cambios });
export const eliminarPromocion = (id: number): Promise<void> => pedir(`/promociones/${id}`, { metodo: 'DELETE' });

/** Pone (o reemplaza) el afiche de una oferta suelta o de todo un lote; devuelve las ofertas afectadas. */
export const subirImagenDePromocion = (objetivo: { id: number } | { lote: string }, archivo: File): Promise<Promocion[]> => {
  const ruta = 'id' in objetivo ? `/promociones/${objetivo.id}/imagen` : `/promociones/lote/${objetivo.lote}/imagen`;
  return pedir<Promocion | Promocion[]>(ruta, { metodo: 'PUT', archivo: { datos: archivo, tipo: archivo.type } }).then((r) => (Array.isArray(r) ? r : [r]));
};
export const quitarImagenDePromocion = (objetivo: { id: number } | { lote: string }): Promise<Promocion[]> => {
  const ruta = 'id' in objetivo ? `/promociones/${objetivo.id}/imagen` : `/promociones/lote/${objetivo.lote}/imagen`;
  return pedir<Promocion | Promocion[]>(ruta, { metodo: 'DELETE' }).then((r) => (Array.isArray(r) ? r : [r]));
};

export interface DatosLote {
  productoIds: number[];
  /** Porcentaje de descuento: cada producto queda con su propio precio de oferta, redondeado al peso. */
  descuento: number;
  titulo: string | null;
  desde: string;
  hasta: string;
}

/** Varios productos en oferta con el mismo descuento (todo o nada). */
export const crearPromocionesEnLote = (datos: DatosLote): Promise<Promocion[]> => pedir('/promociones/lote', { metodo: 'POST', cuerpo: datos });
export const editarLote = (lote: string, cambios: Partial<Pick<DatosLote, 'descuento' | 'desde' | 'hasta'>> & { titulo?: string | null; activa?: boolean }): Promise<Promocion[]> =>
  pedir(`/promociones/lote/${lote}`, { metodo: 'PATCH', cuerpo: cambios });
export const eliminarLote = (lote: string): Promise<void> => pedir(`/promociones/lote/${lote}`, { metodo: 'DELETE' });
