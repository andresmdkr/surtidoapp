import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { listarCampanas, listarCatalogo, listarCategorias, listarEtiquetasDelCatalogo, listarSecciones, type ProductoCatalogo } from '../../api/catalogo';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { CarruselDeCampanas } from '../../componentes/catalogo/CarruselDeCampanas';
import { DetalleDeProducto } from '../../componentes/catalogo/DetalleDeProducto';
import { TarjetaDeProducto } from '../../componentes/catalogo/TarjetaDeProducto';
import { EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { Paginacion } from '../../componentes/Paginacion';
import { BarraCarrito, PanelCarrito } from '../../carrito/PanelCarrito';
import { BotonRepetirPedido } from '../../carrito/RepetirPedido';
import { Encabezado } from '../../layout/Encabezado';
import { PedidoPorTexto } from '../../componentes/catalogo/PedidoPorTexto';
import { PedidoSugerido } from '../../componentes/catalogo/PedidoSugerido';
import { Deslizable } from '../../componentes/Deslizable';
import { useDebounce } from '../../utilidades/useDebounce';
import { useFiltrosEnUrl } from '../../utilidades/useFiltrosEnUrl';

const LIMITE = 24;
const REJILLA = 'm-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 sm:grid-cols-3 lg:grid-cols-3 2xl:grid-cols-4';

/**
 * Catálogo para el comercio, pensado para recorrerlo con el pulgar: arriba, buscador, categorías y filtros que quedan a
 * mano al deslizar; en la portada, las promociones y cada categoría como una tira de productos con «Mostrar todos»;
 * al buscar o filtrar, una grilla de productos. Cada producto se suma con un toque y se abre para ver su detalle.
 */
export function CatalogoComercio({ soloOfertas = false }: { soloOfertas?: boolean } = {}) {
  const { perfil, tiene } = useAuth();
  const puedePedir = perfil?.rol === 'comercio' && tiene('pedidos:crear');
  const esPreventista = perfil?.rol === 'preventista';
  // Todo lo elegido vive en la dirección (?cat=2&buscar=yerba…): se puede volver atrás, compartir o llegar desde otra pantalla.
  const [f, fijar] = useFiltrosEnUrl({ buscar: '', cat: '', ofertas: soloOfertas ? '1' : '', etiqueta: '', campana: '', pagina: '1' }, 'catalogo');
  const [abierto, setAbierto] = useState<ProductoCatalogo | null>(null);

  const buscar = f.buscar;
  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const categoriaId = f.cat ? Number(f.cat) : null;
  const etiquetaId = f.etiqueta ? Number(f.etiqueta) : null;
  const ofertas = f.ofertas === '1';
  const pagina = Math.max(1, Number(f.pagina) || 1);
  const hayFiltro = Boolean(buscar.trim() || categoriaId || etiquetaId || ofertas || f.campana);

  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const campanas = useQuery({ queryKey: ['catalogo', 'campanas'], queryFn: listarCampanas });
  const etiquetas = useQuery({ queryKey: ['catalogo', 'etiquetas'], queryFn: listarEtiquetasDelCatalogo });
  const secciones = useQuery({ queryKey: ['catalogo', 'secciones'], queryFn: () => listarSecciones(10), enabled: !hayFiltro });
  const filtros = { pagina, limite: LIMITE, buscar: buscarDiferido, categoriaId, ofertas, etiquetaId, campana: f.campana };
  const resultados = useQuery({ queryKey: ['catalogo', filtros], queryFn: () => listarCatalogo(filtros), enabled: hayFiltro, placeholderData: keepPreviousData });

  const campanaElegida = campanas.data?.find((c) => c.clave === f.campana);
  const categoriaElegida = categorias.data?.find((c) => c.id === categoriaId);
  const etiquetaElegida = etiquetas.data?.find((e) => e.id === etiquetaId);
  const titulo = campanaElegida?.titulo ?? (f.campana ? 'Promoción' : buscar.trim() ? `Resultados para «${buscar.trim()}»` : categoriaElegida && ofertas ? `${categoriaElegida.nombre} en oferta` : categoriaElegida?.nombre ?? (etiquetaElegida ? etiquetaElegida.nombre : ofertas ? 'Ofertas' : 'Productos'));
  const total = resultados.data?.total ?? 0;
  const limpiar = (): void => fijar({ buscar: '', cat: '', ofertas: '', etiqueta: '', campana: '', pagina: '1' });

  const chip = (activo: boolean): string => `flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors ${activo ? 'border-oscuro bg-oscuro text-white' : 'border-transparent bg-suave text-tinta hover:bg-suave-2'}`;

  return (
    <>
      <Encabezado titulo={soloOfertas ? 'Ofertas' : 'Catálogo'} subtitulo={puedePedir ? 'Tocá un producto para ver su detalle y el + para sumarlo a tu pedido. Precios con IVA incluido.' : 'Todos los precios incluyen IVA.'} />

      <div className="flex gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {puedePedir && (
            <div>
              <BotonRepetirPedido />
            </div>
          )}
          {esPreventista && (
            <Alerta tipo="info" accion={<Link to="/comercios" className="text-[13px] font-semibold whitespace-nowrap">Ir a Mi cartera →</Link>}>
              Acá consultás precios, promociones y qué hay en stock. Para cargar un pedido, entrá a un comercio de tu cartera y tocá «Tomar pedido».
            </Alerta>
          )}

          {/* Buscador, categorías y filtros: quedan fijos arriba al deslizar por el catálogo. */}
          <div className="sticky top-14 z-20 -mx-4 flex flex-col gap-2.5 border-b border-linea bg-superficie/95 px-4 pt-2 pb-2.5 backdrop-blur lg:top-0 lg:mx-0 lg:rounded-b-[14px] lg:px-0">
            <div className="relative">
              <label htmlFor="buscar-catalogo" className="sr-only">
                Buscar en el catálogo
              </label>
              <Icono nombre="buscar" tamano={16} grosor={2} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-apagado" />
              <input
                id="buscar-catalogo"
                type="search"
                value={buscar}
                onChange={(e) => fijar({ buscar: e.target.value, pagina: '1' })}
                placeholder="Buscar productos"
                className="h-11 w-full rounded-full border-0 bg-suave pr-4 pl-10 text-[15px] focus:bg-superficie focus:ring-2 focus:ring-acento/40 focus:outline-none"
              />
            </div>

            <div role="group" aria-label="Categorías" className="-mx-4 flex gap-5 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
              {[{ id: null as number | null, nombre: 'Todo' }, ...(categorias.data ?? [])].map((c) => {
                const activa = (c.id === null ? !categoriaId : categoriaId === c.id);
                return (
                  <button
                    key={c.id ?? 'todo'}
                    type="button"
                    aria-pressed={activa}
                    onClick={() => fijar({ cat: c.id === null ? '' : String(c.id), pagina: '1', campana: '', ...(c.id === null ? { ofertas: '', etiqueta: '' } : {}) })}
                    className={`shrink-0 cursor-pointer border-0 border-b-2 bg-transparent px-0.5 pt-1 pb-1.5 text-[14.5px] whitespace-nowrap transition-colors ${activa ? 'border-tinta font-semibold text-tinta' : 'border-transparent font-medium text-tinta-3 hover:text-tinta'}`}
                  >
                    {c.nombre}
                  </button>
                );
              })}
            </div>

            <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:px-0">
              <button type="button" aria-pressed={ofertas} onClick={() => fijar({ ofertas: ofertas ? '' : '1', campana: '', pagina: '1' })} className={chip(ofertas)}>
                <Icono nombre="oferta" tamano={15} grosor={2.2} />
                Promociones
              </button>
              {(etiquetas.data?.length ?? 0) > 0 && (
                <label className={`relative ${chip(Boolean(etiquetaId))} cursor-pointer pr-8`}>
                  <span className="sr-only">Etiqueta</span>
                  <span aria-hidden="true">{etiquetaElegida ? etiquetaElegida.nombre : 'Etiquetas'}</span>
                  <Icono nombre="derecha" tamano={14} grosor={2.4} className="pointer-events-none absolute right-3 rotate-90" />
                  <select
                    aria-label="Etiqueta"
                    value={f.etiqueta}
                    onChange={(e) => fijar({ etiqueta: e.target.value, campana: '', pagina: '1' })}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  >
                    <option value="">Todas las etiquetas</option>
                    {etiquetas.data?.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nombre} ({e.cantidadProductos})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {f.campana && (
                <button type="button" onClick={() => fijar({ campana: '', pagina: '1' })} aria-label="Quitar el filtro de promoción" className={chip(true)}>
                  <span className="max-w-[160px] truncate">{campanaElegida?.titulo ?? 'Promoción'}</span>
                  <Icono nombre="cerrar" tamano={13} grosor={2.4} />
                </button>
              )}
              {hayFiltro && (
                <button type="button" onClick={limpiar} className="shrink-0 cursor-pointer border-0 bg-transparent px-2 text-[13px] font-semibold text-acento hover:underline">
                  Limpiar
                </button>
              )}
            </div>
          </div>

          {hayFiltro ? (
            <section aria-label={titulo} className="flex flex-col gap-3">
              <div className="flex flex-col">
                <h2 className="m-0 text-[22px] leading-tight font-bold tracking-[-0.01em]">{titulo}</h2>
                {resultados.data && (
                  <span className="text-[13.5px] text-apagado">
                    {total} {total === 1 ? 'producto' : 'productos'}
                  </span>
                )}
              </div>
              {resultados.isError && <Alerta tipo="error">No se pudo cargar el catálogo. Revisá tu conexión e intentá de nuevo.</Alerta>}
              {resultados.isLoading && (
                <div role="status" aria-label="Cargando" className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
                  {Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className="aspect-[3/4] animate-pulse rounded-[18px] bg-suave" />
                  ))}
                </div>
              )}
              {resultados.data && resultados.data.datos.length > 0 && (
                <ul className={REJILLA}>
                  {resultados.data.datos.map((p) => (
                    <TarjetaDeProducto key={p.id} producto={p} puedePedir={puedePedir} onAbrir={setAbierto} />
                  ))}
                </ul>
              )}
              {resultados.data && resultados.data.datos.length === 0 && (
                <EstadoVacio icono={ofertas || f.campana ? 'oferta' : 'buscar'} titulo={ofertas && !buscar.trim() && !categoriaId ? 'No hay ofertas por ahora' : 'No encontramos productos'}>
                  {ofertas && !buscar.trim() && !categoriaId ? 'Cuando haya productos con precio especial, aparecen acá. Mientras tanto, mirá el catálogo completo.' : 'Probá con otra palabra o sacá algún filtro.'}
                </EstadoVacio>
              )}
              <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={(n) => fijar({ pagina: String(n) })} />
            </section>
          ) : (
            <div className="flex flex-col gap-6">
              {puedePedir && <PedidoPorTexto />}
              {puedePedir && <PedidoSugerido />}
              {(campanas.data?.length ?? 0) > 0 && (
                <section aria-label="Promociones" className="flex flex-col gap-2">
                  <h2 className="m-0 text-[20px] font-bold tracking-[-0.01em]">Promociones</h2>
                  <CarruselDeCampanas campanas={campanas.data!} />
                </section>
              )}
              {secciones.isError && <Alerta tipo="error">No se pudo cargar el catálogo. Revisá tu conexión e intentá de nuevo.</Alerta>}
              {secciones.isLoading && (
                <div role="status" aria-label="Cargando" className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="aspect-[3/4] animate-pulse rounded-[18px] bg-suave" />
                  ))}
                </div>
              )}
              {secciones.data?.length === 0 && (
                <EstadoVacio icono="catalogo" titulo="Todavía no hay productos">
                  Cuando la distribuidora cargue su catálogo, lo vas a ver acá.
                </EstadoVacio>
              )}
              {secciones.data?.map((s) => (
                <section key={s.categoriaId ?? 'otros'} aria-label={s.nombre} className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="m-0 text-[20px] font-bold tracking-[-0.01em]">{s.nombre}</h2>
                    {s.categoriaId !== null && s.total > s.productos.length && (
                      <button type="button" onClick={() => fijar({ cat: String(s.categoriaId), pagina: '1' })} aria-label={`Mostrar todos los productos de ${s.nombre}`} className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13.5px] font-semibold text-tinta hover:underline">
                        Mostrar todos
                      </button>
                    )}
                  </div>
                  <Deslizable className="-mx-4 scroll-pl-4 gap-3 px-4 pb-1 lg:mx-0 lg:scroll-pl-0 lg:px-0">
                    {s.productos.map((p) => (
                      <TarjetaDeProducto key={p.id} producto={p} puedePedir={puedePedir} onAbrir={setAbierto} enCarrusel />
                    ))}
                  </Deslizable>
                </section>
              ))}
            </div>
          )}
        </div>

        {puedePedir && <PanelCarrito />}
      </div>
      {puedePedir && <BarraCarrito />}
      {abierto && <DetalleDeProducto key={abierto.id} producto={abierto} puedePedir={puedePedir} onCerrar={() => setAbierto(null)} onCambiar={setAbierto} />}
    </>
  );
}
