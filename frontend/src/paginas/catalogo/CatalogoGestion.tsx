import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listarEtiquetas, conCantidad } from '../../api/etiquetas';
import { listarCategorias, listarProductos, obtenerCapacidadesDeEtiqueta, obtenerProducto, type FiltrosProductos, type Producto } from '../../api/catalogo';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { ImagenDeProducto } from '../../componentes/IlustracionDeProducto';
import { Insignia } from '../../componentes/Insignia';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { describirPresentacion, formatearAlicuota, formatearMoneda, nombreDeUnidad } from '../../utilidades/formato';
import { ErrorDeImagen, prepararImagen } from '../../utilidades/imagen';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { GestorCategorias } from './GestorCategorias';
import { GestorEtiquetas } from './GestorEtiquetas';
import { ProductoFormulario } from './ProductoFormulario';

const LIMITE = 20;
type Orden = NonNullable<FiltrosProductos['orden']>;

function Miniatura({ producto, grande = false }: { producto: Producto; grande?: boolean }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-linea bg-suave ${grande ? 'size-12' : 'size-10'}`}>
      <ImagenDeProducto url={producto.imagenUrl} nombre={producto.nombre} recortar />
    </span>
  );
}

function EncabezadoOrdenable({ etiqueta, columna, orden, direccion, onOrdenar, alinear = 'left' }: { etiqueta: string; columna: Orden; orden: Orden; direccion: 'asc' | 'desc'; onOrdenar: (c: Orden) => void; alinear?: 'left' | 'right' }) {
  const activo = orden === columna;
  return (
    <span role="columnheader" aria-sort={activo ? (direccion === 'asc' ? 'ascending' : 'descending') : 'none'} className={alinear === 'right' ? 'text-right' : ''}>
      <button type="button" onClick={() => onOrdenar(columna)} className="inline-flex items-center gap-1 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase hover:text-tinta">
        {etiqueta}
        <span aria-hidden="true" className={activo ? 'text-acento' : 'opacity-40'}>
          {activo && direccion === 'desc' ? '↓' : '↑'}
        </span>
      </button>
    </span>
  );
}

/** Catálogo y precios para quien administra la distribuidora: alta, edición y baja lógica de productos. */
export function CatalogoGestion() {
  const esMovil = useEsMovil();
  const [buscar, setBuscar] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [etiquetaId, setEtiquetaId] = useState('');
  const [estado, setEstado] = useState<NonNullable<FiltrosProductos['estado']>>('activos');
  const [bajoStock, setBajoStock] = useState(false);
  const [orden, setOrden] = useState<Orden>('nombre');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('asc');
  const [pagina, setPagina] = useState(1);
  const [formulario, setFormulario] = useState<{ producto?: Producto; foto?: File } | null>(null);
  // «Cargar con una foto»: se ofrece de entrada (antes de abrir el formulario) si el asistente está activado.
  const capacidadesEtiqueta = useQuery({ queryKey: ['productos', 'leer-etiqueta'], queryFn: obtenerCapacidadesDeEtiqueta, staleTime: 300_000, retry: false });
  const selectorFoto = useRef<HTMLInputElement>(null);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const elegirFoto = async (lista: FileList | null): Promise<void> => {
    const elegida = lista?.[0];
    if (selectorFoto.current) selectorFoto.current.value = '';
    if (!elegida) return;
    setErrorFoto(null);
    try {
      const foto = await prepararImagen(elegida); // se achica si pesa más de 2 MB
      setAviso(null);
      setFormulario({ foto });
    } catch (e) {
      setErrorFoto(e instanceof ErrorDeImagen ? e.message : 'No se pudo preparar la foto.');
    }
  };
  const [categoriasAbiertas, setCategoriasAbiertas] = useState(false);
  const [etiquetasAbiertas, setEtiquetasAbiertas] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  // Llegar desde el buscador global (`/catalogo?producto=12`) abre directamente ese producto.
  const [parametros, setParametros] = useSearchParams();
  const idPedido = Number(parametros.get('producto'));
  const productoPedido = useQuery({ queryKey: ['producto', idPedido], queryFn: () => obtenerProducto(idPedido), enabled: Number.isInteger(idPedido) && idPedido > 0, retry: false });
  const cerrarProductoPedido = (): void => setParametros((p) => { p.delete('producto'); return p; }, { replace: true });

  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros: FiltrosProductos = { pagina, limite: LIMITE, buscar: buscarDiferido, categoriaId: categoriaId ? Number(categoriaId) : null, etiquetaId: etiquetaId ? Number(etiquetaId) : null, estado, bajoStock: bajoStock || undefined, orden, direccion };

  const productos = useQuery({ queryKey: ['productos', filtros], queryFn: () => listarProductos(filtros), placeholderData: keepPreviousData });
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const etiquetas = useQuery({ queryKey: ['etiquetas'], queryFn: listarEtiquetas });

  const cambiarFiltro = <T,>(fijar: (v: T) => void) => (valor: T): void => {
    fijar(valor);
    setPagina(1);
  };
  const ordenar = (columna: Orden): void => {
    if (orden === columna) setDireccion((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrden(columna);
      setDireccion('asc');
    }
    setPagina(1);
  };
  const abrir = (producto?: Producto): void => {
    setAviso(null);
    setFormulario(producto ? { producto } : {});
  };

  const total = productos.data?.total ?? 0;
  const hayFiltros = Boolean(buscarDiferido || categoriaId || etiquetaId || bajoStock || estado !== 'activos');

  return (
    <>
      <Encabezado titulo="Catálogo y precios" subtitulo={productos.data ? `${total} ${total === 1 ? 'producto' : 'productos'}${hayFiltros ? ' con estos filtros' : ''}. Los precios incluyen IVA.` : 'Productos, categorías y precios.'} />

      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}

      <div>
        <Link to="/catalogo/precios" className="inline-flex h-11 items-center gap-2 rounded-chico border border-borde-2 bg-superficie px-4 text-[14px] font-semibold text-tinta no-underline shadow-suave hover:bg-suave-2 hover:text-tinta lg:h-10 lg:text-[13px]">
          Actualizar precios
        </Link>
      </div>

      <BuscadorYFiltros
        etiqueta="Buscar producto"
        placeholder="Buscar por nombre o código"
        valor={buscar}
        onCambio={cambiarFiltro(setBuscar)}
        filtrosActivos={[categoriaId, etiquetaId, estado !== 'activos' ? estado : '', bajoStock ? 'x' : ''].filter(Boolean).length}
        onLimpiar={() => {
          setCategoriaId('');
          setEtiquetaId('');
          setEstado('activos');
          setBajoStock(false);
          setPagina(1);
        }}
        filtros={
          <>
            <div className="w-[190px]">
              <Selector etiqueta="Categoría" etiquetaOculta={!esMovil} value={categoriaId} onChange={(e) => cambiarFiltro(setCategoriaId)(e.target.value)}>
                <option value="">Todas las categorías</option>
                {categorias.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Selector>
            </div>
            {(etiquetas.data?.length ?? 0) > 0 && (
              <div className="w-[190px]">
                <Selector etiqueta="Etiqueta" etiquetaOculta={!esMovil} value={etiquetaId} onChange={(e) => cambiarFiltro(setEtiquetaId)(e.target.value)}>
                  <option value="">Todas las etiquetas</option>
                  {etiquetas.data?.map((e) => (
                    <option key={e.id} value={e.id}>
                      {conCantidad(e)}
                    </option>
                  ))}
                </Selector>
              </div>
            )}
            <div className="w-[150px]">
              <Selector etiqueta="Estado" etiquetaOculta={!esMovil} value={estado} onChange={(e) => cambiarFiltro(setEstado)(e.target.value as typeof estado)}>
                <option value="activos">Activos</option>
                <option value="inactivos">Inactivos</option>
                <option value="todos">Todos</option>
              </Selector>
            </div>
            <label className="flex h-10 items-center gap-2 text-[13px] text-tinta-2">
              <input type="checkbox" checked={bajoStock} onChange={(e) => cambiarFiltro(setBajoStock)(e.target.checked)} className="size-4 accent-acento" />
              Solo stock bajo
            </label>
            <div className="flex gap-2">
              <Boton variante="secundario" onClick={() => setCategoriasAbiertas(true)}>
                Categorías
              </Boton>
              <Boton variante="secundario" onClick={() => setEtiquetasAbiertas(true)}>
                Etiquetas
              </Boton>
            </div>
          </>
        }
        accion={<BotonFlotante texto="Nuevo producto" onClick={() => abrir()} />}
      />

      {capacidadesEtiqueta.data?.disponible && (
        <section aria-label="Cargar con una foto" className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-dashed border-acento/40 bg-acento-fondo/40 p-3.5">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-acento-fondo text-acento">
            <Icono nombre="chispa" tamano={18} grosor={2.1} />
          </span>
          <div className="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
            <span className="text-[14px] font-semibold">Cargá un producto con una foto</span>
            <span className="text-[12.5px] text-tinta-2">Sacale una foto al envase o a la etiqueta (o elegí una): el asistente completa el nombre, la descripción, la categoría y las unidades por bulto. Después revisás y guardás.</span>
          </div>
          <input ref={selectorFoto} type="file" accept="image/*" className="sr-only" aria-label="Foto del producto" onChange={(e) => void elegirFoto(e.target.files)} />
          <Boton variante="secundario" onClick={() => selectorFoto.current?.click()}>
            Elegir foto
          </Boton>
        </section>
      )}
      {errorFoto && <Alerta tipo="error">{errorFoto}</Alerta>}

      {productos.isError && <Alerta tipo="error">No se pudo cargar el catálogo. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {esMovil ? (
        <>
          {productos.isLoading && <CargandoFilas />}
          {productos.data && productos.data.datos.length > 0 && (
            <ListaMovil etiqueta="Productos">
              {productos.data.datos.map((p) => (
                <FilaMovil
                  key={p.id}
                  onClick={() => abrir(p)}
                  ariaLabel={`Editar ${p.nombre}`}
                  inicio={<Miniatura producto={p} grande />}
                  titulo={p.nombre}
                  subtitulo={`${describirPresentacion(p.unidadVenta, p.unidadesPorBulto)}${p.categoriaNombre ? ` · ${p.categoriaNombre}` : ''}${p.etiquetas.length > 0 ? ` · ${p.etiquetas.map((t) => `#${t.nombre}`).join(' ')}` : ''}`}
                  etiquetas={
                    <>
                      {p.stock === 0 ? <Insignia tono="error">Sin stock</Insignia> : p.bajoMinimo ? <Insignia tono="aviso">Stock bajo</Insignia> : null}
                      {!p.activo && <Insignia>Inactivo</Insignia>}
                    </>
                  }
                  final={formatearMoneda(p.precio)}
                  finalDetalle={`${p.stock} ${nombreDeUnidad(p.unidadVenta, p.stock)}`}
                />
              ))}
            </ListaMovil>
          )}
        </>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Productos" className="min-w-[860px]">
            <div role="row" className="grid grid-cols-[minmax(0,1fr)_130px_130px_150px_90px_80px] items-center gap-3.5 border-b border-linea py-2">
              <EncabezadoOrdenable etiqueta="Producto" columna="nombre" orden={orden} direccion={direccion} onOrdenar={ordenar} />
              <span role="columnheader" className="text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
                Presentación
              </span>
              <EncabezadoOrdenable etiqueta="Precio" columna="precio" orden={orden} direccion={direccion} onOrdenar={ordenar} alinear="right" />
              <EncabezadoOrdenable etiqueta="Stock" columna="stock" orden={orden} direccion={direccion} onOrdenar={ordenar} />
              <span role="columnheader" className="text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
                Estado
              </span>
              <span role="columnheader" className="sr-only">
                Acciones
              </span>
            </div>

            {productos.isLoading && <CargandoFilas />}
            {productos.data?.datos.map((p) => (
              <div role="row" key={p.id} className="grid h-[58px] grid-cols-[minmax(0,1fr)_130px_130px_150px_90px_80px] items-center gap-3.5 border-b border-linea-2">
                <div role="cell" className="flex min-w-0 items-center gap-3">
                  <Miniatura producto={p} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13.5px] font-semibold">{p.nombre}</span>
                    <span className="truncate text-[11.5px] text-apagado">{[p.codigo, p.categoriaNombre, ...p.etiquetas.map((t) => `#${t.nombre}`)].filter(Boolean).join(' · ') || 'Sin código ni categoría'}</span>
                  </div>
                </div>
                <div role="cell" className="flex flex-col gap-0.5 text-[13px]">
                  <span>{describirPresentacion(p.unidadVenta, p.unidadesPorBulto)}</span>
                  <span className="text-[11.5px] text-apagado">IVA {formatearAlicuota(p.alicuotaIva)}</span>
                </div>
                <div role="cell" className="flex flex-col items-end gap-0.5">
                  <span className="text-[13.5px] font-semibold">{formatearMoneda(p.precio)}</span>
                  <span className="text-[11.5px] text-apagado">Sin IVA {formatearMoneda(p.precioNeto)}</span>
                </div>
                <div role="cell" className="flex flex-col items-start gap-1">
                  <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                    {p.stock} <span className="text-[11.5px] font-normal text-apagado">{nombreDeUnidad(p.unidadVenta, p.stock)}</span>
                    {p.stock === 0 ? <Insignia tono="error">Sin stock</Insignia> : p.bajoMinimo ? <Insignia tono="aviso">Stock bajo</Insignia> : null}
                  </span>
                  <span className="text-[11.5px] text-apagado">
                    Mín. {p.stockMinimo}
                    {p.stockReservado > 0 ? ` · Reservado ${p.stockReservado}` : ''}
                  </span>
                </div>
                <div role="cell">{p.activo ? <Insignia tono="exito">Activo</Insignia> : <Insignia>Inactivo</Insignia>}</div>
                <div role="cell" className="text-right">
                  <Boton variante="secundario" className="h-8 px-3" aria-label={`Editar ${p.nombre}`} onClick={() => abrir(p)}>
                    Editar
                  </Boton>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {productos.data && productos.data.datos.length === 0 && (
        <EstadoVacio icono="catalogo" titulo={hayFiltros ? 'No hay productos con esos filtros' : 'Todavía no cargaste productos'}>
          {hayFiltros ? 'Probá con otra búsqueda o sacá algún filtro.' : 'Creá el primero con el botón “Nuevo producto”.'}
        </EstadoVacio>
      )}

      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />

      {formulario && (
        <ProductoFormulario
          producto={formulario.producto}
          fotoInicial={formulario.foto}
          categorias={categorias.data ?? []}
          onCerrar={() => setFormulario(null)}
          onGuardado={(guardado) => {
            setFormulario(null);
            setAviso(formulario.producto ? `Guardamos los cambios de “${guardado.nombre}”.` : `Creamos “${guardado.nombre}”.`);
          }}
        />
      )}
      {productoPedido.data && !formulario && (
        <ProductoFormulario
          producto={productoPedido.data}
          categorias={categorias.data ?? []}
          onCerrar={cerrarProductoPedido}
          onGuardado={(guardado) => {
            cerrarProductoPedido();
            setAviso(`Guardamos los cambios de “${guardado.nombre}”.`);
          }}
        />
      )}
      {productoPedido.isError && !formulario && <Alerta tipo="error">No se encontró ese producto.</Alerta>}
      {categoriasAbiertas && <GestorCategorias onCerrar={() => setCategoriasAbiertas(false)} />}
      {etiquetasAbiertas && <GestorEtiquetas onCerrar={() => setEtiquetasAbiertas(false)} />}
    </>
  );
}
