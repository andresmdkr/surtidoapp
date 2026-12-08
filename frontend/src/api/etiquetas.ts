import { pedir } from './cliente';

/** Una forma libre de agrupar productos (una marca, «sin TACC», «verano»…), además de la categoría. */
export interface Etiqueta {
  id: number;
  nombre: string;
  /** Productos activos que la tienen. */
  cantidadProductos: number;
}

export const listarEtiquetas = (): Promise<Etiqueta[]> => pedir('/etiquetas');
export const crearEtiqueta = (nombre: string): Promise<Etiqueta> => pedir('/etiquetas', { metodo: 'POST', cuerpo: { nombre } });
export const renombrarEtiqueta = (id: number, nombre: string): Promise<Etiqueta> => pedir(`/etiquetas/${id}`, { metodo: 'PATCH', cuerpo: { nombre } });
export const eliminarEtiqueta = (id: number): Promise<void> => pedir(`/etiquetas/${id}`, { metodo: 'DELETE' });
/** Pone o saca la etiqueta a varios productos de una vez. */
export const modificarProductosDeEtiqueta = (id: number, cambios: { agregar?: number[]; quitar?: number[] }): Promise<Etiqueta> =>
  pedir(`/etiquetas/${id}/productos`, { metodo: 'PUT', cuerpo: cambios });

/** «Arcor (12)»: el nombre con la cantidad de productos. */
export const conCantidad = (e: Pick<Etiqueta, 'nombre' | 'cantidadProductos'>): string => `${e.nombre} (${e.cantidadProductos})`;
