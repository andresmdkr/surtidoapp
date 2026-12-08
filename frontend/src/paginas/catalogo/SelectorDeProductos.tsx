import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listarCategorias, listarProductos, type Producto } from '../../api/catalogo';
import { conCantidad, listarEtiquetas } from '../../api/etiquetas';
import { Boton } from '../../componentes/Boton';
import { Icono } from '../../componentes/Icono';
import { ImagenDeProducto } from '../../componentes/IlustracionDeProducto';
import { Selector } from '../../componentes/Selector';
import { describirPresentacion, formatearMoneda } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';

const LIMITE = 100;

interface Props {
  seleccion: Map<number, Producto>;
  onCambiar: (seleccion: Map<number, Producto>) => void;
  error?: string | undefined;
}

/**
 * Elegir los productos de una promoción con casillas, como en una lista de compras: se busca, se filtra por categoría o
 * por etiqueta (con un toque en su botón) y se tildan de a uno o todos los resultados de una vez. Lo elegido queda a la
 * vista abajo y se mantiene aunque cambie la búsqueda.
 */
export function SelectorDeProductos({ seleccion, onCambiar, error }: Props) {
  const [buscar, setBuscar] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [etiquetaId, setEtiquetaId] = useState<number | null>(null);
  const diferida = useDebounce(buscar.trim(), 250);
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const etiquetas = useQuery({ queryKey: ['etiquetas'], queryFn: listarEtiquetas });
  const filtros = { buscar: diferida || undefined, categoriaId: categoriaId ? Number(categoriaId) : null, etiquetaId, estado: 'activos' as const, limite: LIMITE, orden: 'nombre' as const };
  const productos = useQuery({ queryKey: ['productos', 'selector-promocion', filtros], queryFn: () => listarProductos(filtros), placeholderData: keepPreviousData });

  const lista = productos.data?.datos ?? [];
  const total = productos.data?.total ?? 0;
  const todosElegidos = lista.length > 0 && lista.every((p) => seleccion.has(p.id));
  const hayFiltro = Boolean(diferida || categoriaId || etiquetaId);
  const alternar = (p: Producto): void => {
    const nueva = new Map(seleccion);
    if (nueva.has(p.id)) nueva.delete(p.id);
    else nueva.set(p.id, p);
    onCambiar(nueva);
  };
  const alternarTodos = (): void => {
    const nueva = new Map(seleccion);
    if (todosElegidos) for (const p of lista) nueva.delete(p.id);
    else for (const p of lista) nueva.set(p.id, p);
    onCambiar(nueva);
  };
  const chip = (activo: boolean): string => `flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors ${activo ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <label htmlFor="buscar-productos-promocion" className="sr-only">
          Buscar productos
        </label>
        <Icono nombre="buscar" tamano={16} grosor={2} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-apagado" />
        <input
          id="buscar-productos-promocion"
          type="search"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar por nombre o código"
          className="h-11 w-full rounded-full border border-borde bg-superficie pr-4 pl-10 text-[15px] focus:border-acento focus:ring-3 focus:ring-acento/15 focus:outline-none lg:h-10 lg:text-[13.5px]"
        />
      </div>

      {(etiquetas.data?.length ?? 0) > 0 && (
        <div role="group" aria-label="Etiquetas" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {etiquetas.data!.map((e) => (
            <button key={e.id} type="button" aria-pressed={etiquetaId === e.id} onClick={() => setEtiquetaId(etiquetaId === e.id ? null : e.id)} className={chip(etiquetaId === e.id)}>
              {conCantidad(e)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <Selector etiqueta="Categoría" etiquetaOculta value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Todas las categorías</option>
            {categorias.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.cantidadProductos})
              </option>
            ))}
          </Selector>
        </div>
        {hayFiltro && (
          <button
            type="button"
            onClick={() => {
              setBuscar('');
              setCategoriaId('');
              setEtiquetaId(null);
            }}
            className="mb-2.5 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-acento hover:underline"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-chico bg-suave-2 px-3 py-2">
        <span className="text-[13px] text-tinta-2" role="status">
          {productos.isLoading ? 'Cargando…' : `${total} ${total === 1 ? 'producto' : 'productos'}${hayFiltro ? ' con estos filtros' : ''}`}
          {total > LIMITE && ` (se muestran los primeros ${LIMITE}: afiná la búsqueda)`}
        </span>
        {lista.length > 0 && (
          <Boton variante="secundario" className="h-9 px-3" aria-pressed={todosElegidos} onClick={alternarTodos}>
            {todosElegidos ? `Quitar los ${lista.length}` : `Elegir los ${lista.length}`}
          </Boton>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-error">
          {error}
        </p>
      )}

      <ul aria-label="Productos para elegir" className="m-0 flex max-h-[420px] list-none flex-col divide-y divide-linea-2 overflow-y-auto rounded-chico border border-linea p-0">
        {lista.length === 0 && !productos.isLoading && <li className="px-4 py-6 text-center text-[13.5px] text-apagado">No hay productos con esos filtros.</li>}
        {lista.map((p) => {
          const elegido = seleccion.has(p.id);
          return (
            <li key={p.id}>
              <label className={`flex min-h-[60px] cursor-pointer items-center gap-3 px-3 py-2 transition-colors ${elegido ? 'bg-acento-fondo/60' : 'hover:bg-suave-2/70'}`}>
                <input type="checkbox" checked={elegido} onChange={() => alternar(p)} aria-label={`Elegir ${p.nombre}`} className="size-5 shrink-0 cursor-pointer accent-acento" />
                <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-suave">
                  <ImagenDeProducto url={p.imagenUrl} nombre={p.nombre} recortar />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{p.nombre}</span>
                  <span className="text-[12px] text-apagado">{describirPresentacion(p.unidadVenta, p.unidadesPorBulto)}</span>
                </span>
                <span className="shrink-0 text-[13.5px] font-semibold">{formatearMoneda(p.precio)}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
