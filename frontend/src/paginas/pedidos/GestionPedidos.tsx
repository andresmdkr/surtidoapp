import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { confirmarPedido, contadoresPedidos, entregarPedido, ETIQUETA_MOTIVO, listarPedidos, prepararPedido, type EstadoPedido, type PedidoResumen } from '../../api/pedidos';
import { listarZonas } from '../../api/zonas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { Paginacion } from '../../componentes/Paginacion';
import { ChipFecha, EstadoPedidoTexto } from '../../componentes/PedidosUi';
import { Pestanas } from '../../componentes/Pestanas';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { useFiltrosEnUrl } from '../../utilidades/useFiltrosEnUrl';

const LIMITE = 15;

const PESTANAS = [
  { id: 'pendiente', etiqueta: 'Por confirmar', estados: 'pendiente', contador: 'pendiente' },
  { id: 'revisar', etiqueta: 'A revisar', estados: 'revisar', contador: 'revisar' },
  { id: 'confirmado', etiqueta: 'Confirmados', estados: 'confirmado', contador: 'confirmado' },
  { id: 'preparado', etiqueta: 'Preparados', estados: 'preparado', contador: 'preparado' },
  { id: 'entregado', etiqueta: 'Entregados', estados: 'entregado', contador: null },
  { id: 'todos', etiqueta: 'Todos', estados: '', contador: null },
] as const;
type IdPestana = (typeof PESTANAS)[number]['id'];

const ACCION: Partial<Record<EstadoPedido, string>> = { pendiente: 'Confirmar', revisar: 'Revisar', confirmado: 'Preparar', preparado: 'Entregar' };

/** Pedidos que llegan a la distribuidora: se confirman, preparan y entregan desde acá. */
export function GestionPedidos() {
  const esMovil = useEsMovil();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { tiene } = useAuth();
  // Pestaña, página, búsqueda y zona viven en la dirección: al abrir un pedido y volver, la lista queda como estaba.
  const [f, fijar] = useFiltrosEnUrl({ estado: 'pendiente', pagina: '1', buscar: '', zona: '' }, 'pedidos');
  const pestana: IdPestana = PESTANAS.some((p) => p.id === f.estado) ? (f.estado as IdPestana) : 'pendiente';
  const pagina = Math.max(1, Number(f.pagina) || 1);
  const buscar = f.buscar;
  const zonaId = f.zona;
  const setPestana = (p: IdPestana): void => fijar({ estado: p, pagina: '1' });
  const setPagina = (n: number): void => fijar({ pagina: String(n) });
  const setBuscar = (v: string): void => fijar({ buscar: v, pagina: '1' });
  const setZonaId = (v: string): void => fijar({ zona: v, pagina: '1' });
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso' | 'error'; texto: string; id?: number } | null>(null);

  const filtros = { pagina, limite: LIMITE, estado: PESTANAS.find((p) => p.id === pestana)!.estados || undefined, buscar: buscar.trim() || undefined, zonaId: zonaId ? Number(zonaId) : undefined };
  const pedidos = useQuery({ queryKey: ['pedidos', filtros], queryFn: () => listarPedidos(filtros), placeholderData: keepPreviousData });
  const contadores = useQuery({ queryKey: ['pedidos', 'contadores'], queryFn: contadoresPedidos });
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas, staleTime: 300_000 });

  const refrescar = (): Promise<void> => cliente.invalidateQueries({ queryKey: ['pedidos'] });
  const alFallar = (e: unknown): void => {
    setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo completar la acción. Intentá de nuevo.' });
    void refrescar();
  };

  const confirmar = useMutation({
    mutationFn: (p: PedidoResumen) => confirmarPedido(p.id),
    onSuccess: async ({ confirmado, pedido }) => {
      setAviso(
        confirmado
          ? { tipo: 'exito', texto: `Pedido #${pedido.numero} confirmado: el stock quedó reservado.` }
          : { tipo: 'aviso', id: pedido.id, texto: `El pedido #${pedido.numero} quedó para revisar: ${pedido.motivos.map((m) => ETIQUETA_MOTIVO[m] ?? m).join(', ')}.` },
      );
      await refrescar();
    },
    onError: alFallar,
  });
  const preparar = useMutation({
    mutationFn: (p: PedidoResumen) => prepararPedido(p.id),
    onSuccess: async (p) => {
      setAviso({ tipo: 'exito', texto: `Pedido #${p.numero} preparado.` });
      await refrescar();
    },
    onError: alFallar,
  });
  const entregar = useMutation({
    mutationFn: (p: PedidoResumen) => entregarPedido(p.id),
    onSuccess: async (p) => {
      setAviso({ tipo: 'exito', texto: `Pedido #${p.numero} entregado: se descontó el stock y se cargó en la cuenta corriente.` });
      await Promise.all([refrescar(), cliente.invalidateQueries({ queryKey: ['stock'] })]);
    },
    onError: alFallar,
  });
  const trabajando = confirmar.isPending || preparar.isPending || entregar.isPending;

  /** Botón de la fila según el estado y los permisos de quien mira. */
  const accion = (p: PedidoResumen) => {
    const etiqueta = ACCION[p.estado];
    if (!etiqueta) return null;
    const detalle = `${etiqueta} el pedido #${p.numero}`;
    if (p.estado === 'revisar') return !tiene('pedidos:confirmar') ? null : <Boton variante="secundario" className="h-8 px-3" aria-label={detalle} onClick={() => navegar(`/pedidos/${p.id}`)}>{etiqueta}</Boton>;
    if (p.estado === 'preparado') {
      return tiene('pedidos:entregar') ? <Boton variante="secundario" className="h-8 px-3" aria-label={detalle} disabled={trabajando} onClick={() => entregar.mutate(p)}>{etiqueta}</Boton> : null;
    }
    if (!tiene(p.estado === 'pendiente' ? 'pedidos:confirmar' : 'pedidos:preparar')) return null;
    const mutacion = p.estado === 'pendiente' ? confirmar : preparar;
    return <Boton variante="secundario" className="h-8 px-3" aria-label={detalle} disabled={trabajando} onClick={() => mutacion.mutate(p)}>{etiqueta}</Boton>;
  };

  const total = pedidos.data?.total ?? 0;
  const resumen = contadores.data
    ? `${contadores.data.pendiente} por confirmar · ${contadores.data.revisar} a revisar · ${contadores.data.confirmado + contadores.data.preparado} para entregar`
    : 'Pedidos recibidos, su estado y la fecha de entrega.';

  return (
    <>
      <Encabezado titulo="Pedidos" subtitulo={resumen} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pestanas
          etiqueta="Estado de los pedidos"
          // Cada pestaña muestra cuántos pedidos tiene; «A revisar» va en rojo porque espera una decisión.
          pestanas={PESTANAS.map((p) => ({ id: p.id, texto: p.etiqueta, contador: p.contador ? (contadores.data?.[p.contador] ?? 0) : 0, urgente: p.id === 'revisar' }))}
          activa={pestana}
          onCambiar={setPestana}
        />
        {!esMovil && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select aria-label="Filtrar por zona" value={zonaId} onChange={(e) => { setZonaId(e.target.value) }} className="h-9 rounded-chico border border-borde bg-superficie px-2.5 text-[13px]">
              <option value="">Todas las zonas</option>
              {zonas.data?.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
            </select>
            <input type="search" aria-label="Buscar pedido" placeholder="Comercio o número…" value={buscar} onChange={(e) => { setBuscar(e.target.value) }} className="h-9 w-48 rounded-chico border border-borde bg-superficie px-3 text-[13px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15" />
          </div>
        )}
      </div>

      {esMovil && (
        <BuscadorYFiltros
          etiqueta="Buscar pedido"
          placeholder="Comercio o número…"
          valor={buscar}
          onCambio={(v) => {
            setBuscar(v);
          }}
          filtrosActivos={zonaId ? 1 : 0}
          onLimpiar={() => {
            setZonaId('');
          }}
          filtros={
            <Selector etiqueta="Zona de reparto" value={zonaId} onChange={(e) => { setZonaId(e.target.value) }}>
              <option value="">Todas las zonas</option>
              {zonas.data?.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.nombre}
                </option>
              ))}
            </Selector>
          }
        />
      )}

      {aviso && (
        <Alerta tipo={aviso.tipo}>
          {aviso.texto} {aviso.id && <Link to={`/pedidos/${aviso.id}`} className="font-semibold">Ver el pedido →</Link>}
        </Alerta>
      )}
      {pedidos.isError && <Alerta tipo="error">No se pudieron cargar los pedidos. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {esMovil ? (
        <>
          {pedidos.isLoading && <CargandoFilas filas={5} />}
          {pedidos.data && pedidos.data.datos.length > 0 && (
            <ul aria-label="Pedidos" className="m-0 -mx-4 flex list-none flex-col p-0">
              {pedidos.data.datos.map((p) => (
                <li key={p.id} className="cursor-pointer border-b border-linea-2 px-4 py-3 active:bg-suave-2" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) navegar(`/pedidos/${p.id}`); }}>
                  <Link to={`/pedidos/${p.id}`} aria-label={`Pedido #${p.numero} de ${p.comercio.nombre}`} className="flex items-center gap-3 text-tinta no-underline hover:text-tinta">
                    <ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[15px] leading-tight font-semibold">{p.comercio.nombre}</span>
                      <span className="truncate text-[12.5px] text-apagado">#{p.numero}{p.comercio.zona ? ` · ${p.comercio.zona}` : ''}</span>
                      {!accion(p) && <EstadoPedidoTexto estado={p.estado} />}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                      <span className="text-[14.5px] font-semibold">{formatearMoneda(p.total)}</span>
                      <span className="text-[11.5px] text-apagado">{formatearFecha(p.creadoEn)}</span>
                    </span>
                  </Link>
                  {accion(p) && (
                    <div className="mt-2 flex items-center justify-between gap-3 pl-[52px]">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <EstadoPedidoTexto estado={p.estado} />
                        {p.estado === 'revisar' && p.motivos.length > 0 && <span className="truncate text-[12px] text-apagado">{p.motivos.map((m) => ETIQUETA_MOTIVO[m] ?? m).join(' · ')}</span>}
                      </span>
                      <span className="shrink-0 [&>button]:h-10 [&>button]:min-w-[116px]">{accion(p)}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
      <div>
        <div role="table" aria-label="Pedidos">
          <div role="row" className="hidden grid-cols-[52px_minmax(0,1fr)_230px_110px_110px] gap-3.5 md:grid border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
            <span role="columnheader">Entrega</span>
            <span role="columnheader">Comercio</span>
            <span role="columnheader">Estado</span>
            <span role="columnheader" className="text-right">Total</span>
            <span role="columnheader" className="sr-only">Acción</span>
          </div>
          {pedidos.isLoading && <CargandoFilas filas={5} />}
          {pedidos.data?.datos.map((p) => (
            <div role="row" key={p.id} className="grid cursor-pointer grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 md:h-[62px] md:grid-cols-[52px_minmax(0,1fr)_230px_110px_110px] md:gap-x-3.5 md:py-0 border-b border-linea-2 hover:bg-suave-2/70" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) navegar(`/pedidos/${p.id}`); }}>
              <div role="cell"><ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} /></div>
              <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                <Link to={`/pedidos/${p.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">{p.comercio.nombre}</Link>
                <span className="truncate text-[11.5px] text-apagado">#{p.numero}{p.comercio.zona ? ` · ${p.comercio.zona}` : ''} · {formatearFecha(p.creadoEn)}</span>
              </div>
              <div role="cell" className="col-start-2 row-start-2 flex min-w-0 flex-col gap-0.5 md:col-start-auto md:row-start-auto">
                <EstadoPedidoTexto estado={p.estado} />
                {p.estado === 'revisar' && p.motivos.length > 0 && <span className="truncate text-[11.5px] text-apagado">{p.motivos.map((m) => ETIQUETA_MOTIVO[m] ?? m).join(' · ')}</span>}
              </div>
              <span role="cell" className="col-start-3 row-start-1 text-right text-[13.5px] font-semibold md:col-start-auto md:row-start-auto">{formatearMoneda(p.total)}</span>
              <div role="cell" className="col-start-3 row-start-2 flex justify-end md:col-start-auto md:row-start-auto">{accion(p)}</div>
            </div>
          ))}
        </div>
      </div>
      )}

      {pedidos.data && pedidos.data.datos.length === 0 && (
        <EstadoVacio icono="pedidos" titulo="No hay pedidos para mostrar">
          {buscar || zonaId ? 'Probá con otra búsqueda o quitá el filtro de zona.' : 'Cuando haya pedidos en este estado los vas a ver acá.'}
        </EstadoVacio>
      )}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />
    </>
  );
}
