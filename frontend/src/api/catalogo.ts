import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type UnidadVenta = 'unidad' | 'caja' | 'bulto' | 'pack' | 'display';
export const UNIDADES_VENTA: readonly UnidadVenta[] = ['unidad', 'caja', 'bulto', 'pack', 'display'];
export const ALICUOTAS_IVA = [21, 10.5, 27, 5, 2.5, 0] as const;

export interface Categoria {
  id: number;
  nombre: string;
  cantidadProductos: number;
}

/** Producto para quien gestiona el catálogo (administrador). */
export interface Producto {
  id: number;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  imagenUrl: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  /** Precio con IVA incluido, como string numérico ("62000.00"). */
  precio: string;
  alicuotaIva: number;
  precioNeto: string;
  stock: number;
  stockReservado: number;
  stockDisponible: number;
  stockMinimo: number;
  bajoMinimo: boolean;
  activo: boolean;
  precioActualizadoEn: string;
  /** Etiquetas del producto (una marca, un grupo…), además de la categoría. */
  etiquetas: { id: number; nombre: string }[];
}

export type Disponibilidad = 'disponible' | 'ultimas' | 'sin_stock';

/** Producto para quien arma pedidos: sin cantidades de stock. */
export interface ProductoCatalogo {
  id: number;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  imagenUrl: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  precio: string;
  alicuotaIva: number;
  /** Precio sin IVA (con la oferta, si la hay). */
  precioNeto: string;
  disponibilidad: Disponibilidad;
  /** Con una oferta vigente, `precio` es el de oferta y acá va el precio normal (para mostrarlo tachado). */
  precioNormal?: string;
  /** Hasta cuándo rige la oferta ('aaaa-mm-dd'). */
  ofertaHasta?: string;
}

export interface FiltrosProductos {
  pagina?: number;
  limite?: number;
  buscar?: string;
  categoriaId?: number | null;
  /** Solo los productos que tienen esta etiqueta. */
  etiquetaId?: number | null;
  estado?: 'activos' | 'inactivos' | 'todos';
  bajoStock?: boolean;
  orden?: 'nombre' | 'precio' | 'stock' | 'actualizado';
  direccion?: 'asc' | 'desc';
}

export interface DatosProducto {
  nombre: string;
  codigo: string | null;
  descripcion: string | null;
  categoriaId: number | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  precio: string;
  alicuotaIva: number;
  stockMinimo: number;
  /** Las etiquetas del producto (reemplazan a las que tenía). */
  etiquetaIds?: number[];
  /** Solo al crear. */
  stockInicial?: number;
  /** Solo al editar. */
  activo?: boolean;
}

export const listarProductos = (f: FiltrosProductos): Promise<Pagina<Producto>> =>
  pedir(`/productos${construirConsulta({ ...f })}`);

export const obtenerProducto = (id: number): Promise<Producto> => pedir(`/productos/${id}`);

export const crearProducto = (datos: DatosProducto): Promise<Producto> => pedir('/productos', { metodo: 'POST', cuerpo: datos });

export const editarProducto = (id: number, cambios: Partial<DatosProducto>): Promise<Producto> =>
  pedir(`/productos/${id}`, { metodo: 'PATCH', cuerpo: cambios });

export const subirImagenProducto = (id: number, archivo: File): Promise<Producto> =>
  pedir(`/productos/${id}/imagen`, { metodo: 'PUT', archivo: { datos: archivo, tipo: archivo.type } });

/** Lo que el asistente lee de la foto de un producto (propuesta: la persona revisa y guarda). */
export interface LecturaDeEtiqueta {
  legible: boolean;
  motivo: string | null;
  nombre: string | null;
  descripcion: string | null;
  categoriaId: number | null;
  unidadesPorBulto: number | null;
}

export const obtenerCapacidadesDeEtiqueta = (): Promise<{ disponible: boolean }> => pedir('/productos/leer-etiqueta');
export const leerEtiqueta = (archivo: File): Promise<LecturaDeEtiqueta> => pedir('/productos/leer-etiqueta', { metodo: 'POST', archivo: { datos: archivo, tipo: archivo.type } });

export const quitarImagenProducto = (id: number): Promise<Producto> => pedir(`/productos/${id}/imagen`, { metodo: 'DELETE' });

export const listarCategorias = (): Promise<Categoria[]> => pedir('/categorias');
export const crearCategoria = (nombre: string): Promise<Categoria> => pedir('/categorias', { metodo: 'POST', cuerpo: { nombre } });
export const renombrarCategoria = (id: number, nombre: string): Promise<{ id: number; nombre: string }> =>
  pedir(`/categorias/${id}`, { metodo: 'PATCH', cuerpo: { nombre } });
export const eliminarCategoria = (id: number): Promise<void> => pedir(`/categorias/${id}`, { metodo: 'DELETE' });

export interface FiltrosCatalogo {
  pagina?: number;
  limite?: number;
  buscar?: string;
  categoriaId?: number | null;
  /** Solo los productos que hoy están en oferta. */
  ofertas?: boolean;
  etiquetaId?: number | null;
  /** Solo los productos de una promoción vigente («l:<lote>» o «p:<id>»). */
  campana?: string;
}

export const listarCatalogo = (f: FiltrosCatalogo): Promise<Pagina<ProductoCatalogo>> => pedir(`/catalogo${construirConsulta({ ...f })}`);

/** Una categoría con una muestra de sus primeros productos (la portada del catálogo). */
export interface SeccionDelCatalogo {
  categoriaId: number | null;
  nombre: string;
  total: number;
  productos: ProductoCatalogo[];
}
export const listarSecciones = (limite = 10): Promise<SeccionDelCatalogo[]> => pedir(`/catalogo/secciones${construirConsulta({ limite })}`);

/** Etiquetas con productos para pedir (para filtrar el catálogo). */
export interface EtiquetaDelCatalogo {
  id: number;
  nombre: string;
  cantidadProductos: number;
}
export const listarEtiquetasDelCatalogo = (): Promise<EtiquetaDelCatalogo[]> => pedir('/catalogo/etiquetas');

/** Una promoción vigente tal como la ve el comercio (en su inicio y en el catálogo). */
export interface Campana {
  /** «l:<lote>» o «p:<id>»: es lo que se usa para filtrar el catálogo. */
  clave: string;
  titulo: string;
  imagenUrl: string | null;
  descuentoMin: number;
  descuentoMax: number;
  hasta: string;
  cantidadProductos: number;
  fotos: string[];
}
/** Un producto del «pedido de siempre»: la cantidad que suele pedir y por qué se sugiere. */
export interface ProductoSugerido {
  producto: ProductoCatalogo;
  cantidad: number;
  motivo: string;
}
export interface PedidoSugerido {
  pedidosAnalizados: number;
  faltaHistoria: boolean;
  sugerencias: ProductoSugerido[];
}
export const obtenerPedidoSugerido = (): Promise<PedidoSugerido> => pedir('/sugerencias/pedido');
/** Lo que entendió el asistente de un pedido escrito o dictado (propone: el comercio revisa y confirma). */
export interface LineaDeTexto {
  producto: ProductoCatalogo;
  cantidad: number;
  /** Lo que escribió la persona. */
  texto: string;
}
export interface DudaDeTexto {
  texto: string;
  cantidad: number;
  opciones: ProductoCatalogo[];
}
export interface PedidoDeTexto {
  lineas: LineaDeTexto[];
  dudas: DudaDeTexto[];
  noEncontrado: string[];
}
export const obtenerCapacidades = (): Promise<{ pedidoPorTexto: boolean }> => pedir('/sugerencias/capacidades');
export const interpretarPedidoEscrito = (texto: string): Promise<PedidoDeTexto> => pedir('/sugerencias/texto', { metodo: 'POST', cuerpo: { texto } });
export const listarCampanas = (): Promise<Campana[]> => pedir('/catalogo/campanas');

/** Todos los productos activos (en varias páginas de 100), para armar la actualización de precios. */
export async function listarTodosLosProductosActivos(): Promise<Producto[]> {
  const todos: Producto[] = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const respuesta = await listarProductos({ pagina, limite: 100, estado: 'activos', orden: 'nombre', direccion: 'asc' });
    todos.push(...respuesta.datos);
    if (todos.length >= respuesta.total || respuesta.datos.length === 0) break;
  }
  return todos;
}

export interface CambioDePrecio {
  productoId: number;
  precio: string;
}

/** Aplica el precio nuevo a varios productos en una sola operación (todo o nada). */
export const actualizarPrecios = (cambios: CambioDePrecio[], descripcion?: string): Promise<{ actualizados: number; sinCambios: number }> =>
  pedir('/productos/precios', { metodo: 'POST', cuerpo: { cambios, descripcion } });
