import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import type { Disponibilidad, UnidadVenta } from '../api/catalogo';
import { useAuth } from '../auth/ContextoAuth';
import { calcularTotales, type TotalesCarrito } from '../utilidades/iva';

export const MAX_CANTIDAD = 9999;

export interface ItemCarrito {
  productoId: number;
  nombre: string;
  codigo: string | null;
  imagenUrl: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  /** Precio con IVA que se le mostró a la persona (el servidor avisa si cambió). */
  precio: string;
  alicuotaIva: number;
  disponibilidad: Disponibilidad;
  cantidad: number;
}

export type ProductoParaCarrito = Omit<ItemCarrito, 'cantidad'>;

interface Estado {
  items: ItemCarrito[];
  /** Identifica este envío: reintentarlo (por un corte de red, por ejemplo) no duplica el pedido. */
  clave: string;
}

type Accion =
  | { tipo: 'agregar'; producto: ProductoParaCarrito; cantidad: number }
  | { tipo: 'cantidad'; productoId: number; cantidad: number }
  | { tipo: 'quitar'; productoId: number }
  | { tipo: 'reemplazar'; items: ItemCarrito[] }
  | { tipo: 'actualizarPrecios'; precios: Map<number, string> }
  | { tipo: 'vaciar' }
  | { tipo: 'cargar'; estado: Estado };

const nuevaClave = (): string => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
const limitar = (n: number): number => Math.max(1, Math.min(MAX_CANTIDAD, Math.floor(n)));

function reductor(estado: Estado, accion: Accion): Estado {
  switch (accion.tipo) {
    case 'agregar': {
      const existente = estado.items.find((i) => i.productoId === accion.producto.productoId);
      if (existente) {
        return { ...estado, items: estado.items.map((i) => (i === existente ? { ...i, ...accion.producto, cantidad: limitar(i.cantidad + accion.cantidad) } : i)) };
      }
      return { ...estado, items: [...estado.items, { ...accion.producto, cantidad: limitar(accion.cantidad) }] };
    }
    case 'cantidad':
      return { ...estado, items: estado.items.map((i) => (i.productoId === accion.productoId ? { ...i, cantidad: limitar(accion.cantidad) } : i)) };
    case 'quitar':
      return { ...estado, items: estado.items.filter((i) => i.productoId !== accion.productoId) };
    case 'reemplazar':
      return { ...estado, items: accion.items.map((i) => ({ ...i, cantidad: limitar(i.cantidad) })) };
    case 'actualizarPrecios':
      return { ...estado, items: estado.items.map((i) => (accion.precios.has(i.productoId) ? { ...i, precio: accion.precios.get(i.productoId)! } : i)) };
    case 'vaciar':
      return { items: [], clave: nuevaClave() };
    case 'cargar':
      return accion.estado;
  }
}

interface ValorCarrito {
  items: ItemCarrito[];
  totales: TotalesCarrito;
  clave: string;
  cantidadDe: (productoId: number) => number;
  agregar: (producto: ProductoParaCarrito, cantidad?: number) => void;
  cambiarCantidad: (productoId: number, cantidad: number) => void;
  quitar: (productoId: number) => void;
  /** Reemplaza el carrito (por ejemplo, al repetir un pedido). */
  reemplazar: (items: ItemCarrito[]) => void;
  actualizarPrecios: (precios: Map<number, string>) => void;
  /** Vacía el carrito y arma una clave de envío nueva (después de enviar el pedido). */
  vaciar: () => void;
}

const Contexto = createContext<ValorCarrito | null>(null);
const claveDeAlmacenamiento = (usuarioId: number): string => `marquez.carrito.${usuarioId}`;

function leerGuardado(usuarioId: number): Estado | null {
  try {
    const crudo = localStorage.getItem(claveDeAlmacenamiento(usuarioId));
    if (!crudo) return null;
    const datos = JSON.parse(crudo) as { items?: ItemCarrito[]; clave?: string };
    if (!Array.isArray(datos.items) || typeof datos.clave !== 'string') return null;
    // Se descartan los elementos que no tengan la forma esperada (datos viejos o alterados).
    const items = datos.items.filter((i) => Number.isInteger(i?.productoId) && Number.isInteger(i?.cantidad) && i.cantidad > 0 && typeof i.precio === 'string' && typeof i.nombre === 'string');
    return { items, clave: datos.clave };
  } catch {
    return null;
  }
}

/**
 * Carrito de compras del comercio. Se guarda en el navegador (por usuario) para que no se pierda si se
 * recarga la página o se corta la conexión, y se vacía al enviar el pedido.
 */
export function ProveedorCarrito({ children }: { children: ReactNode }) {
  const { perfil } = useAuth();
  const usuarioId = perfil?.id ?? null;
  const [estado, despachar] = useReducer(reductor, { items: [], clave: nuevaClave() });
  const usuarioCargado = useRef<number | null>(null);

  // Al cambiar de usuario se carga SU carrito (o uno vacío); nunca se mezclan los de dos personas.
  useEffect(() => {
    if (usuarioCargado.current === usuarioId) return;
    usuarioCargado.current = usuarioId;
    despachar({ tipo: 'cargar', estado: (usuarioId !== null ? leerGuardado(usuarioId) : null) ?? { items: [], clave: nuevaClave() } });
  }, [usuarioId]);

  useEffect(() => {
    if (usuarioId === null || usuarioCargado.current !== usuarioId) return;
    try {
      if (estado.items.length === 0) localStorage.removeItem(claveDeAlmacenamiento(usuarioId));
      else localStorage.setItem(claveDeAlmacenamiento(usuarioId), JSON.stringify(estado));
    } catch {
      /* sin almacenamiento disponible (modo privado, cuota llena): el carrito sigue funcionando en memoria */
    }
  }, [estado, usuarioId]);

  const agregar = useCallback((producto: ProductoParaCarrito, cantidad = 1) => despachar({ tipo: 'agregar', producto, cantidad }), []);
  const cambiarCantidad = useCallback((productoId: number, cantidad: number) => despachar({ tipo: 'cantidad', productoId, cantidad }), []);
  const quitar = useCallback((productoId: number) => despachar({ tipo: 'quitar', productoId }), []);
  const reemplazar = useCallback((items: ItemCarrito[]) => despachar({ tipo: 'reemplazar', items }), []);
  const actualizarPrecios = useCallback((precios: Map<number, string>) => despachar({ tipo: 'actualizarPrecios', precios }), []);
  const vaciar = useCallback(() => despachar({ tipo: 'vaciar' }), []);

  const valor = useMemo<ValorCarrito>(
    () => ({
      items: estado.items,
      totales: calcularTotales(estado.items),
      clave: estado.clave,
      cantidadDe: (productoId) => estado.items.find((i) => i.productoId === productoId)?.cantidad ?? 0,
      agregar,
      cambiarCantidad,
      quitar,
      reemplazar,
      actualizarPrecios,
      vaciar,
    }),
    [estado, agregar, cambiarCantidad, quitar, reemplazar, actualizarPrecios, vaciar],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useCarrito(): ValorCarrito {
  const valor = useContext(Contexto);
  if (!valor) throw new Error('useCarrito debe usarse dentro de <ProveedorCarrito>');
  return valor;
}
