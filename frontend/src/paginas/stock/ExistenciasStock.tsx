import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listarCategorias } from '../../api/catalogo';
import { listarExistencias, type EstadoDeExistencia, type Existencia, type FiltrosExistencias, type OrdenDeExistencia, type Rotacion } from '../../api/stock';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Selector } from '../../componentes/Selector';
import { formatearMoneda, nombreDeUnidad } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import type { ProductoElegido } from './MovimientoFormulario';

const LIMITE = 25;

const ETIQUETA_ESTADO: Record<EstadoDeExistencia, string> = {
  todos: 'Todos los productos',
  sin_stock: 'Sin stock',
  stock_bajo: 'Stock bajo',
  baja_rotacion: 'Baja rotación',
  sin_ventas: 'Sin ventas en 90 días',
};
const ETIQUETA_ORDEN: Record<OrdenDeExistencia, string> = {
  nombre: 'Nombre',
  stock: 'Más stock primero',
  valor: 'Más valor primero',
  rotacion: 'Menos rotación primero',
};
const ROTACION: Record<Rotacion, { texto: string; tono: 'error' | 'aviso' | 'neutro' }> = {
  sin_ventas: { texto: 'Sin ventas', tono: 'error' },
  baja: { texto: 'Baja rotación', tono: 'aviso' },
  normal: { texto: 'Rota normal', tono: 'neutro' },
  nuevo: { texto: 'Nuevo', tono: 'neutro' },
};

const elegido = (e: Existencia): ProductoElegido => ({ id: e.id, nombre: e.nombre, codigo: e.codigo, stock: e.stock, stockReservado: e.stockReservado, unidadVenta: e.unidadVenta, unidadesPorBulto: e.unidadesPorBulto });

/** Qué tan urgente es reponer según los días que alcanza (rojo hasta 3, amarillo hasta 7). */
const colorAlcance = (e: Existencia): string => (e.sinStock || (e.diasDeStock !== null && e.diasDeStock <= 3) ? 'font-semibold text-error' : e.diasDeStock !== null && e.diasDeStock <= 7 ? 'font-semibold text-aviso' : 'text-tinta-3');
const colorStock = (e: Existencia): string => (e.sinStock ? 'text-error' : e.bajoMinimo ? 'text-aviso' : '');

/** Cuánto alcanza lo que hay, en palabras: «12 días», «menos de 1 día» o, si es mucho, «más de 2 años». */
export function describirAlcance(dias: number): string {
  if (dias === 0) return 'menos de 1 día';
  if (dias >= 730) return `más de ${Math.floor(dias / 365)} años`;
  if (dias >= 365) return 'más de un año';
  return `${dias} ${dias === 1 ? 'día' : 'días'}`;
}

function Alcance({ e }: { e: Existencia }) {
  if (e.diasDeStock === null) return <span className="text-apagado">—</span>;
  return <span className={colorAlcance(e)}>{describirAlcance(e.diasDeStock)}</span>;
}

/** Lo vendido en la ventana de 90 días, en unidades enteras (más claro que «0,02 por día» en lo que casi no se mueve). */
const vendido = (e: Existencia): string => `${e.vendido90} ${nombreDeUnidad(e.unidadVenta, e.vendido90)}`;

/** La rotación como etiqueta de color y, si hay de más, cuántos días de venta cubre lo que hay (de ahí sale «pedir menos»). */
function EtiquetaRotacion({ e }: { e: Existencia }) {
  const r = ROTACION[e.rotacion];
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Insignia tono={r.tono}>{r.texto}</Insignia>
      {e.rotacion === 'sin_ventas' && e.stock > 0 && <span className="text-[11px] font-semibold text-error">Stock parado</span>}
    </span>
  );
}

function Tarjeta({ titulo, valor, detalle, tono, activa, onClick }: { titulo: string; valor: string; detalle: string; tono?: 'error' | 'aviso'; activa: boolean; onClick: () => void }) {
  const color = tono === 'error' ? 'text-error' : tono === 'aviso' ? 'text-aviso' : '';
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={`flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-tarjeta border p-3 text-left transition-colors sm:gap-1 sm:p-4 ${activa ? 'border-acento bg-acento-fondo/40' : 'border-linea bg-suave-2 hover:bg-suave lg:bg-transparent'}`}
    >
      <span className="truncate text-[12px] text-apagado">{titulo}</span>
      <span className={`truncate text-[19px] font-semibold tracking-[-0.02em] sm:text-[24px] ${color}`}>{valor}</span>
      <span className="text-[12px] text-apagado">{detalle}</span>
    </button>
  );
}

/**
 * Existencias: cuánto hay de cada producto (con buscador), a qué ritmo se vende y cuáles rotan poco. Sirve para consultar el
 * stock sin ir al catálogo y para decidir qué pedir menos: la baja rotación son los productos con stock para más de 60 días
 * de venta (o que no se vendieron en 90 días).
 */
export function Existencias({ onIngresar }: { onIngresar: (p: ProductoElegido) => void }) {
  const esMovil = useEsMovil();
  const [buscar, setBuscar] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [estado, setEstado] = useState<EstadoDeExistencia>('todos');
  const [orden, setOrden] = useState<OrdenDeExistencia>('nombre');
  const [pagina, setPagina] = useState(1);
  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros: FiltrosExistencias = { pagina, limite: LIMITE, buscar: buscarDiferido, categoriaId: categoriaId ? Number(categoriaId) : null, estado, orden };
  const existencias = useQuery({ queryKey: ['stock', 'existencias', filtros], queryFn: () => listarExistencias(filtros), placeholderData: keepPreviousData });
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const resumen = existencias.data?.resumen;

  const cambiar = <T,>(fijar: (v: T) => void) => (v: T): void => {
    fijar(v);
    setPagina(1);
  };
  const elegirTarjeta = (e: EstadoDeExistencia): void => {
    setEstado((actual) => (actual === e ? 'todos' : e));
    setPagina(1);
  };
  const hayFiltros = Boolean(buscarDiferido || categoriaId || estado !== 'todos');

  return (
    <>
      {resumen && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
          <Tarjeta titulo="Productos activos" valor={String(resumen.productos)} detalle={`Valen ${formatearMoneda(resumen.valorTotal)} (sin IVA)`} activa={estado === 'todos'} onClick={() => elegirTarjeta('todos')} />
          <Tarjeta
            titulo="Sin stock o stock bajo"
            valor={String(resumen.sinStock + resumen.stockBajo)}
            detalle={`${resumen.sinStock} sin stock · ${resumen.stockBajo} bajo el mínimo`}
            tono={resumen.sinStock > 0 ? 'error' : resumen.stockBajo > 0 ? 'aviso' : undefined}
            activa={estado === 'stock_bajo'}
            onClick={() => elegirTarjeta('stock_bajo')}
          />
          <Tarjeta
            titulo="Baja rotación"
            valor={String(resumen.bajaRotacion)}
            detalle={resumen.bajaRotacion > 0 ? `${formatearMoneda(resumen.valorBajaRotacion)} parados: pedí menos` : 'Nada se mueve de menos'}
            tono={resumen.bajaRotacion > 0 ? 'aviso' : undefined}
            activa={estado === 'baja_rotacion'}
            onClick={() => elegirTarjeta('baja_rotacion')}
          />
          <Tarjeta titulo="Sin ventas en 90 días" valor={String(resumen.sinVentas)} detalle="Con stock y sin salida" tono={resumen.sinVentas > 0 ? 'error' : undefined} activa={estado === 'sin_ventas'} onClick={() => elegirTarjeta('sin_ventas')} />
        </div>
      )}

      <BuscadorYFiltros
        etiqueta="Buscar producto"
        placeholder="Buscar por nombre o código"
        valor={buscar}
        onCambio={cambiar(setBuscar)}
        filtrosActivos={[categoriaId, estado !== 'todos' ? estado : '', orden !== 'nombre' ? orden : ''].filter(Boolean).length}
        onLimpiar={() => {
          setCategoriaId('');
          setEstado('todos');
          setOrden('nombre');
          setPagina(1);
        }}
        filtros={
          <>
            <div className="w-[200px]">
              <Selector etiqueta="Estado" etiquetaOculta={!esMovil} value={estado} onChange={(e) => cambiar(setEstado)(e.target.value as EstadoDeExistencia)}>
                {(Object.keys(ETIQUETA_ESTADO) as EstadoDeExistencia[]).map((k) => (
                  <option key={k} value={k}>
                    {ETIQUETA_ESTADO[k]}
                  </option>
                ))}
              </Selector>
            </div>
            <div className="w-[180px]">
              <Selector etiqueta="Categoría" etiquetaOculta={!esMovil} value={categoriaId} onChange={(e) => cambiar(setCategoriaId)(e.target.value)}>
                <option value="">Todas las categorías</option>
                {categorias.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Selector>
            </div>
            <div className="w-[190px]">
              <Selector etiqueta="Ordenar por" etiquetaOculta={!esMovil} value={orden} onChange={(e) => cambiar(setOrden)(e.target.value as OrdenDeExistencia)}>
                {(Object.keys(ETIQUETA_ORDEN) as OrdenDeExistencia[]).map((k) => (
                  <option key={k} value={k}>
                    {ETIQUETA_ORDEN[k]}
                  </option>
                ))}
              </Selector>
            </div>
          </>
        }
      />

      <p className="m-0 text-[12px] text-apagado">Todo se mide con las ventas de los últimos 90 días. Baja rotación: lo que hay alcanza para más de 60 días a ese ritmo, o no se vendió nada en 90 días. Los productos dados de alta hace menos de 90 días no se juzgan.</p>

      {existencias.isError && <Alerta tipo="error">No se pudieron cargar las existencias. Revisá tu conexión e intentá de nuevo.</Alerta>}
      {existencias.isLoading && <CargandoFilas />}

      {existencias.data && existencias.data.datos.length > 0 && (esMovil ? (
        <ListaMovil etiqueta="Existencias">
          {existencias.data.datos.map((e) => (
            <FilaMovil
              key={e.id}
              onClick={() => onIngresar(elegido(e))}
              ariaLabel={`Ingresar mercadería de ${e.nombre}`}
              titulo={e.nombre}
              subtitulo={[e.codigo, e.categoriaNombre].filter(Boolean).join(' · ')}
              etiquetas={
                <>
                  <EtiquetaRotacion e={e} />
                  <span className="w-full text-[12px] text-apagado">
                    {e.vendido90 > 0 ? `Vendió ${vendido(e)} en 90 días · alcanza ` : 'Sin ventas en 90 días'}
                    {e.vendido90 > 0 && <Alcance e={e} />}
                  </span>
                </>
              }
              final={<span className={colorStock(e)}>{e.stock}</span>}
              finalDetalle={nombreDeUnidad(e.unidadVenta, e.stock)}
            />
          ))}
        </ListaMovil>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Existencias" className="min-w-[980px]">
            <div role="row" className="grid grid-cols-[minmax(0,1fr)_90px_100px_110px_120px_150px_120px_100px] gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
              <span role="columnheader">Producto</span>
              <span role="columnheader" className="text-right">Stock</span>
              <span role="columnheader" className="text-right">Disponible</span>
              <span role="columnheader" className="text-right">Vendió (90 días)</span>
              <span role="columnheader">Alcanza</span>
              <span role="columnheader">Rotación</span>
              <span role="columnheader" className="text-right">Valor</span>
              <span role="columnheader" className="sr-only">Acciones</span>
            </div>
            {existencias.data.datos.map((e) => (
              <div role="row" key={e.id} className="grid min-h-[56px] grid-cols-[minmax(0,1fr)_90px_100px_110px_120px_150px_120px_100px] items-center gap-3.5 border-b border-linea-2 py-1.5 text-[13.5px]">
                <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-semibold">{e.nombre}</span>
                  <span className="truncate text-[11.5px] text-apagado">{[e.codigo, e.categoriaNombre].filter(Boolean).join(' · ')}</span>
                </div>
                <span role="cell" className="flex flex-col items-end gap-0.5 text-right">
                  <span className={`font-semibold ${colorStock(e)}`}>{e.stock}</span>
                  <span className="text-[11px] font-normal text-apagado">{nombreDeUnidad(e.unidadVenta, e.stock)}</span>
                </span>
                <span role="cell" className="text-right text-tinta-3">{e.disponible}{e.stockReservado > 0 && <span className="block text-[11px] text-apagado">{e.stockReservado} reservado{e.stockReservado === 1 ? '' : 's'}</span>}</span>
                <span role="cell" className="text-right text-tinta-3">{e.vendido90 > 0 ? vendido(e) : <span className="text-apagado">—</span>}</span>
                <span role="cell"><Alcance e={e} /></span>
                <div role="cell"><EtiquetaRotacion e={e} /></div>
                <span role="cell" className="text-right text-tinta-3">{formatearMoneda(e.valor)}</span>
                <div role="cell" className="text-right">
                  <Boton variante="secundario" className="h-8 px-3" aria-label={`Ingresar mercadería de ${e.nombre}`} onClick={() => onIngresar(elegido(e))}>
                    Ingresar
                  </Boton>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {existencias.data && existencias.data.datos.length === 0 && (
        <EstadoVacio icono="stock" titulo={hayFiltros ? 'No hay productos con esos filtros' : 'Todavía no hay productos'}>
          {hayFiltros ? 'Probá con otra búsqueda o sacá algún filtro.' : 'Cargá productos desde Catálogo y precios.'}
        </EstadoVacio>
      )}
      <Paginacion pagina={pagina} limite={LIMITE} total={existencias.data?.total ?? 0} onCambiar={setPagina} />
    </>
  );
}
