import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listarCategorias, listarProductos, type Producto } from '../api/catalogo';
import { conCantidad, listarEtiquetas } from '../api/etiquetas';
import { Boton } from './Boton';
import { Selector } from './Selector';
import { SelectorProducto } from './SelectorProducto';

interface Props {
  /** Recibe los productos que se pidió agregar y una frase que dice de dónde salieron («de la etiqueta Arcor»). */
  onAgregar: (productos: Producto[], origen: string) => void;
  /** Mensaje de error del selector de un producto (por ejemplo, «Agregá al menos un producto»). */
  error?: string | undefined;
}

/**
 * Las formas de sumar productos a una selección: uno por uno, todos los que contienen un nombre o marca, una categoría
 * entera o todos los que tienen una etiqueta (se ve cuántos son). No guarda la selección: la maneja quien lo usa.
 */
export function AgregarProductos({ onAgregar, error }: Props) {
  const [busqueda, setBusqueda] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [etiquetaId, setEtiquetaId] = useState('');
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const etiquetas = useQuery({ queryKey: ['etiquetas'], queryFn: listarEtiquetas });
  const etiquetaElegida = etiquetas.data?.find((e) => e.id === Number(etiquetaId));

  const porNombre = useMutation({
    mutationFn: () => listarProductos({ buscar: busqueda.trim(), estado: 'activos', limite: 100, orden: 'nombre' }),
    onSuccess: (r) => onAgregar(r.datos, `que coinciden con «${busqueda.trim()}»`),
  });
  const porCategoria = useMutation({
    mutationFn: () => listarProductos({ categoriaId: Number(categoriaId), estado: 'activos', limite: 100, orden: 'nombre' }),
    onSuccess: (r) => onAgregar(r.datos, `de la categoría ${categorias.data?.find((c) => c.id === Number(categoriaId))?.nombre ?? ''}`.trim()),
  });
  const porEtiqueta = useMutation({
    mutationFn: () => listarProductos({ etiquetaId: Number(etiquetaId), estado: 'activos', limite: 100, orden: 'nombre' }),
    onSuccess: (r) => onAgregar(r.datos, `de la etiqueta ${etiquetaElegida?.nombre ?? ''}`.trim()),
  });

  return (
    <div className="flex flex-col gap-3">
      <SelectorProducto etiqueta="Agregar un producto" valor={null} onElegir={(p) => onAgregar([p], 'elegidos')} error={error} />

      <div className="flex flex-col gap-3 rounded-chico bg-suave-2 p-3">
        <p className="m-0 text-[12.5px] font-semibold text-tinta-2">O agregá varios de una vez</p>

        <div className="flex flex-col gap-1.5">
          <Selector etiqueta="Todos los de una etiqueta" value={etiquetaId} onChange={(e) => setEtiquetaId(e.target.value)} ayuda={etiquetas.data?.length === 0 ? 'Todavía no hay etiquetas: se crean en Catálogo → Etiquetas.' : undefined}>
            <option value="">Elegí una etiqueta</option>
            {etiquetas.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {conCantidad(e)}
              </option>
            ))}
          </Selector>
          <Boton variante="secundario" className="self-start" cargando={porEtiqueta.isPending} disabled={!etiquetaId} onClick={() => porEtiqueta.mutate()}>
            Agregar la etiqueta
          </Boton>
        </div>

        <div className="flex flex-col gap-1.5">
          <Selector etiqueta="Una categoría entera" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Elegí una categoría</option>
            {categorias.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.cantidadProductos})
              </option>
            ))}
          </Selector>
          <Boton variante="secundario" className="self-start" cargando={porCategoria.isPending} disabled={!categoriaId} onClick={() => porCategoria.mutate()}>
            Agregar la categoría
          </Boton>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="promo-por-nombre" className="text-[12.5px] font-semibold text-tinta-2">
            Por nombre o marca (suma todos los que lo contienen)
          </label>
          <div className="flex gap-2">
            <input
              id="promo-por-nombre"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (busqueda.trim()) porNombre.mutate();
                }
              }}
              placeholder="Ej.: Coca-Cola"
              className="h-11 min-w-0 flex-1 rounded-chico border border-borde bg-superficie px-3 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]"
            />
            <Boton variante="secundario" cargando={porNombre.isPending} disabled={!busqueda.trim()} onClick={() => porNombre.mutate()}>
              Agregar todos
            </Boton>
          </div>
        </div>
      </div>
    </div>
  );
}
