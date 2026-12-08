import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import { useAuth } from '../../auth/ContextoAuth';
import { Link, useNavigate } from 'react-router';
import { listarPedidos, type ComisionDelPedido } from '../../api/pedidos';
import { Alerta } from '../../componentes/Alerta';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { ChipFecha, EstadoPedidoTexto } from '../../componentes/PedidosUi';
import { Pestanas } from '../../componentes/Pestanas';
import { BotonRepetirPedido } from '../../carrito/RepetirPedido';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { useFiltrosEnUrl } from '../../utilidades/useFiltrosEnUrl';

const LIMITE = 15;

const GRUPOS = [
  { id: 'todos', etiqueta: 'Todos', estados: '' },
  { id: 'curso', etiqueta: 'En curso', estados: 'pendiente,revisar,confirmado,preparado' },
  { id: 'entregados', etiqueta: 'Entregados', estados: 'entregado' },
  { id: 'cancelados', etiqueta: 'Cancelados', estados: 'cancelado' },
] as const;

const EN_CURSO = ['pendiente', 'revisar', 'confirmado', 'preparado'];

/** Para el preventista: la comisión que le deja cada pedido (en verde si ya la ganó; tachada si se canceló). */
function Comision({ c }: { c: ComisionDelPedido | null | undefined }) {
  if (!c) return null;
  const color = c.situacion === 'ganada' ? 'text-exito' : c.situacion === 'sin_comision' ? 'text-apagado line-through' : 'text-tinta-3';
  return (
    <span className={`text-[12px] font-medium ${color}`} title={c.situacion === 'estimada' ? 'Se cobra cuando se entregue' : undefined}>
      Comisión {formatearMoneda(c.monto)}
    </span>
  );
}

/** Historial de pedidos del comercio, con su estado y la fecha de entrega. Con `deCartera`, los de los comercios del preventista. */
export function MisPedidos({ deCartera = false }: { deCartera?: boolean }) {
  const { perfil } = useAuth();
  /** Para el preventista: quién cargó el pedido (él, el comercio o alguien de la distribuidora). */
  const origen = (p: { cargadoPor: { id: number; nombre: string; esComercio: boolean } | null }): string | null =>
    !deCartera || !p.cargadoPor ? null : p.cargadoPor.id === perfil?.id ? 'Lo cargaste vos' : p.cargadoPor.esComercio ? 'Lo hizo el comercio' : `Lo cargó ${p.cargadoPor.nombre}`;
  const esMovil = useEsMovil();
  const navegar = useNavigate();
  // El grupo y la página viven en la dirección: al abrir un pedido y volver, la lista queda como estaba.
  // Se abre en «Todos»: primero lo que está en curso y después el resto.
  const [f, fijar] = useFiltrosEnUrl({ estado: 'todos', pagina: '1' }, deCartera ? 'pedidos' : 'mis-pedidos');
  const grupo = (GRUPOS.some((g) => g.id === f.estado) ? f.estado : 'todos') as (typeof GRUPOS)[number]['id'];
  const pagina = Math.max(1, Number(f.pagina) || 1);
  const setGrupo = (g: (typeof GRUPOS)[number]['id']): void => fijar({ estado: g, pagina: '1' });
  const setPagina = (n: number): void => fijar({ pagina: String(n) });
  const filtros = { pagina, limite: LIMITE, estado: GRUPOS.find((g) => g.id === grupo)!.estados || undefined };
  const pedidos = useQuery({ queryKey: ['pedidos', filtros], queryFn: () => listarPedidos(filtros), placeholderData: keepPreviousData });
  const total = pedidos.data?.total ?? 0;
  // En «Todos» se separan los pedidos en curso de los anteriores con un título, si hay de los dos.
  const lista = pedidos.data?.datos ?? [];
  const conTitulos = grupo === 'todos' && lista.some((p) => EN_CURSO.includes(p.estado));
  const tituloAntes = (i: number): string | null => {
    if (!conTitulos) return null;
    const actual = EN_CURSO.includes(lista[i]!.estado);
    if (i > 0 && EN_CURSO.includes(lista[i - 1]!.estado) === actual) return null;
    return actual ? 'En curso' : 'Anteriores';
  };

  return (
    <>
      {deCartera ? (
        <Encabezado titulo="Pedidos de tu cartera" subtitulo="Todos los pedidos de tus comercios: los que cargaste vos y los que hicieron ellos desde la app." />
      ) : (
        <Encabezado titulo="Mis pedidos" subtitulo="El estado de cada pedido y cuándo te lo entregamos." />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pestanas etiqueta="Estado de los pedidos" pestanas={GRUPOS.map((g) => ({ id: g.id, texto: g.etiqueta }))} activa={grupo} onCambiar={setGrupo} />
        {!deCartera && <BotonRepetirPedido />}
      </div>

      {pedidos.isError && <Alerta tipo="error">No se pudieron cargar tus pedidos. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {esMovil ? (
        <>
          {pedidos.isLoading && <CargandoFilas filas={5} />}
          {pedidos.data && pedidos.data.datos.length > 0 && (
            <ListaMovil etiqueta="Pedidos">
              {pedidos.data.datos.map((p, i) => (
                <Fragment key={p.id}>
                {tituloAntes(i) && <li className="list-none px-4 pt-3 pb-1 text-[12px] font-semibold tracking-[0.05em] text-apagado uppercase">{tituloAntes(i)}</li>}
                <FilaMovil
                  a={`/pedidos/${p.id}`}
                  ariaLabel={`Ver el pedido #${p.numero}`}
                  inicio={<ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} />}
                  titulo={deCartera ? `${p.comercio.nombre} · #${p.numero}` : `Pedido #${p.numero}`}
                  subtitulo={`${formatearFecha(p.creadoEn)} · ${p.cantidadLineas} ${p.cantidadLineas === 1 ? 'producto' : 'productos'}`}
                  etiquetas={
                    <>
                      <EstadoPedidoTexto estado={p.estado} />
                      {origen(p) && <span className="text-[12px] text-apagado">· {origen(p)}</span>}
                    </>
                  }
                  final={formatearMoneda(p.total)}
                  finalDetalle={deCartera && p.miComision ? <Comision c={p.miComision} /> : undefined}
                />
                </Fragment>
              ))}
            </ListaMovil>
          )}
        </>
      ) : (
      <div className="overflow-x-auto">
        <div role="table" aria-label="Pedidos" className="min-w-[640px]">
          <div role="row" className="grid grid-cols-[52px_minmax(0,1fr)_210px_110px_70px] gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
            <span role="columnheader">Entrega</span>
            <span role="columnheader">Pedido</span>
            <span role="columnheader">Estado</span>
            <span role="columnheader" className="text-right">Total</span>
            <span role="columnheader" className="sr-only">Ver</span>
          </div>
          {pedidos.isLoading && <CargandoFilas filas={5} />}
          {pedidos.data?.datos.map((p, i) => (
            <Fragment key={p.id}>
            {tituloAntes(i) && <div role="presentation" className="border-b border-linea pt-4 pb-1.5 text-[11.5px] font-semibold tracking-[0.05em] text-apagado uppercase">{tituloAntes(i)}</div>}
            <div role="row" className="grid h-[58px] cursor-pointer grid-cols-[52px_minmax(0,1fr)_210px_110px_70px] items-center gap-3.5 border-b border-linea-2 hover:bg-suave-2/70" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) navegar(`/pedidos/${p.id}`); }}>
              <div role="cell"><ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} /></div>
              <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13.5px] font-semibold">{deCartera ? `${p.comercio.nombre} · #${p.numero}` : `Pedido #${p.numero}`}</span>
                <span className="truncate text-[11.5px] text-apagado">{[formatearFecha(p.creadoEn), `${p.cantidadLineas} ${p.cantidadLineas === 1 ? 'producto' : 'productos'}`, origen(p)].filter(Boolean).join(' · ')}</span>
              </div>
              <div role="cell"><EstadoPedidoTexto estado={p.estado} /></div>
              <span role="cell" className="flex flex-col items-end text-right text-[13.5px] font-semibold">
                {formatearMoneda(p.total)}
                {deCartera && <Comision c={p.miComision} />}
              </span>
              <div role="cell" className="text-right">
                <Link to={`/pedidos/${p.id}`} aria-label={`Ver el pedido #${p.numero}`} className="text-[12.5px] font-semibold">Ver</Link>
              </div>
            </div>
            </Fragment>
          ))}
        </div>
      </div>
      )}

      {pedidos.data && pedidos.data.datos.length === 0 && (
        <EstadoVacio
          icono="pedidos"
          titulo={grupo === 'curso' ? (deCartera ? 'Tus comercios no tienen pedidos en curso' : 'No tenés pedidos en curso') : 'No hay pedidos para mostrar'}
          accion={deCartera ? <Link to="/" className="text-[13px] font-semibold">Ver mi ruta de visitas →</Link> : <Link to="/catalogo" className="text-[13px] font-semibold">Armar un pedido →</Link>}
        >
          {grupo === 'curso' ? (deCartera ? 'Cuando vos o un comercio de tu cartera envíen un pedido, lo ves acá hasta que se entregue.' : 'Cuando envíes un pedido lo vas a ver acá hasta que te lo entreguemos.') : 'Probá con otra pestaña.'}
        </EstadoVacio>
      )}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />
    </>
  );
}
