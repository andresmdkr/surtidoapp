import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CONDICIONES_IVA, ETIQUETA_CONDICION_IVA, listarComercios, listarPreventistas, type CondicionIva, type FiltrosComercios } from '../../api/comercios';
import { obtenerMiResumen, type ComercioParaVisitar } from '../../api/preventistas';
import { listarZonas } from '../../api/zonas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { BarraCredito, describirLimite } from '../../componentes/BarraCredito';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { Avatar, FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Pestanas } from '../../componentes/Pestanas';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { formatearMoneda } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { AsignarPorZona } from './AsignarPorZona';
import { ComercioFormulario } from './ComercioFormulario';
import { MapaDeComercios } from './MapaDeComercios';

const LIMITE = 20;
type Orden = NonNullable<FiltrosComercios['orden']>;

/** Para el preventista: en qué anda cada comercio con sus pedidos (lo que más le sirve para decidir a quién visitar). */
function PedidosDelComercio({ v, limite }: { v: ComercioParaVisitar | undefined; limite: number }) {
  if (!v) return <span className="text-apagado">—</span>;
  if (v.pedidoEnCurso) return <span className="font-semibold text-exito">Pedido en curso</span>;
  if (v.diasSinPedir === null) return <span className="font-semibold text-aviso">Nunca pidió</span>;
  if (v.diasSinPedir >= limite) return <span className="font-semibold text-aviso">Hace {v.diasSinPedir} días que no pide</span>;
  return <span className="text-tinta-2">Pidió hace {v.diasSinPedir} {v.diasSinPedir === 1 ? 'día' : 'días'}</span>;
}

const IVA_CORTO: Record<CondicionIva, string> = { responsable_inscripto: 'Resp. inscripto', monotributo: 'Monotributo', exento: 'Exento', consumidor_final: 'Cons. final' };
const TONO_IVA: Record<CondicionIva, 'acento' | 'neutro'> = { responsable_inscripto: 'acento', monotributo: 'neutro', exento: 'neutro', consumidor_final: 'neutro' };

function EncabezadoOrdenable({ etiqueta, columna, orden, direccion, onOrdenar }: { etiqueta: string; columna: Orden; orden: Orden; direccion: 'asc' | 'desc'; onOrdenar: (c: Orden) => void }) {
  const activo = orden === columna;
  return (
    <span role="columnheader" aria-sort={activo ? (direccion === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onOrdenar(columna)} className="inline-flex items-center gap-1 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase hover:text-tinta">
        {etiqueta}
        <span aria-hidden="true" className={activo ? 'text-acento' : 'opacity-40'}>
          {activo && direccion === 'desc' ? '↓' : '↑'}
        </span>
      </button>
    </span>
  );
}

const VISTAS = [
  { id: 'lista', texto: 'Lista' },
  { id: 'mapa', texto: 'Mapa' },
] as const;

/** Cambia entre la lista de comercios y el mapa. */
export function SelectorDeVista({ vista, onCambiar }: { vista: 'lista' | 'mapa'; onCambiar: (v: 'lista' | 'mapa') => void }) {
  return <Pestanas etiqueta="Vista de comercios" pestanas={VISTAS} activa={vista} onCambiar={onCambiar} />;
}

/** Comercios clientes: en lista (zona, IVA, deuda y crédito) o en un mapa con todos los negocios. */
export function ComerciosPagina() {
  const [parametros, fijarParametros] = useSearchParams();
  const vista = parametros.get('vista') === 'mapa' ? 'mapa' : 'lista';
  const cambiar = (v: 'lista' | 'mapa'): void =>
    fijarParametros((p) => {
      if (v === 'mapa') p.set('vista', 'mapa');
      else p.delete('vista');
      return p;
    }, { replace: true });
  const selector = <SelectorDeVista vista={vista} onCambiar={cambiar} />;
  return vista === 'mapa' ? <MapaDeComercios selector={selector} /> : <ListaDeComercios selector={selector} />;
}

/** Lista de comercios clientes con su zona, condición frente al IVA, deuda y estado de crédito. */
function ListaDeComercios({ selector }: { selector: ReactNode }) {
  const { tiene, perfil } = useAuth();
  const esPreventista = perfil?.rol === 'preventista';
  const navegar = useNavigate();
  const esMovil = useEsMovil();
  const [parametros] = useSearchParams();
  const [buscar, setBuscar] = useState('');
  const [zonaId, setZonaId] = useState(parametros.get('zonaId') ?? '');
  const [preventistaId, setPreventistaId] = useState('');
  const [asignandoZona, setAsignandoZona] = useState(false);
  const [condicionIva, setCondicionIva] = useState<CondicionIva | ''>('');
  const [deuda, setDeuda] = useState<'con_saldo' | 'vencida' | ''>('');
  const [estado, setEstado] = useState<NonNullable<FiltrosComercios['estado']>>('activos');
  const [orden, setOrden] = useState<Orden>('nombre');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('asc');
  const [pagina, setPagina] = useState(1);
  const [creando, setCreando] = useState(false);

  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros: FiltrosComercios = { pagina, limite: LIMITE, buscar: buscarDiferido, zonaId: zonaId === 'sin' ? 'sin' : zonaId ? Number(zonaId) : null, preventistaId: preventistaId === 'sin' ? 'sin' : preventistaId ? Number(preventistaId) : null, estado, condicionIva, deuda, orden, direccion };
  const comercios = useQuery({ queryKey: ['comercios', filtros], queryFn: () => listarComercios(filtros), placeholderData: keepPreviousData });
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas });
  // El preventista ve, de cada comercio, hace cuánto que no pide (sale de su resumen, el mismo que usa la ruta del inicio).
  const miResumen = useQuery({ queryKey: ['preventista', 'resumen'], queryFn: obtenerMiResumen, enabled: esPreventista });
  const visita = (id: number): ComercioParaVisitar | undefined => miResumen.data?.visitas.find((v) => v.id === id);
  const limiteSinPedir = miResumen.data?.diasSinPedir ?? 14;
  const puedeAsignar = tiene('comercios:gestionar');
  const preventistas = useQuery({ queryKey: ['preventistas'], queryFn: listarPreventistas, enabled: puedeAsignar });
  const verCuenta = comercios.data?.datos.some((c) => c.cuenta) ?? false;

  const cambiar = <T,>(fijar: (v: T) => void) => (valor: T): void => {
    fijar(valor);
    setPagina(1);
  };
  const ordenar = (columna: Orden): void => {
    if (orden === columna) setDireccion((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrden(columna);
      setDireccion(columna === 'nombre' ? 'asc' : 'desc');
    }
    setPagina(1);
  };

  const total = comercios.data?.total ?? 0;
  const hayFiltros = Boolean(buscarDiferido || zonaId || preventistaId || condicionIva || deuda || estado !== 'activos');
  const columnas = verCuenta ? 'grid-cols-[minmax(0,1fr)_150px_140px_190px_110px_90px]' : 'grid-cols-[minmax(0,1fr)_170px_150px_90px]';

  return (
    <>
      <Encabezado titulo={esPreventista ? 'Mi cartera' : 'Comercios'} subtitulo={comercios.data ? `${total} ${total === 1 ? 'comercio' : 'comercios'}${hayFiltros ? ' con estos filtros' : esPreventista ? ' que atendés' : ''}.` : esPreventista ? 'Los comercios que atendés.' : 'Comercios clientes de la distribuidora.'} />

      {selector}

      <BuscadorYFiltros
        etiqueta="Buscar comercio"
        placeholder={esMovil ? 'Buscar comercio…' : 'Buscar por nombre, CUIT o dirección'}
        valor={buscar}
        onCambio={cambiar(setBuscar)}
        filtrosActivos={[zonaId, preventistaId, condicionIva, deuda, estado !== 'activos' ? estado : ''].filter(Boolean).length}
        onLimpiar={() => {
          setZonaId('');
          setPreventistaId('');
          setCondicionIva('');
          setDeuda('');
          setEstado('activos');
          setPagina(1);
        }}
        filtros={
          <>
            <div className="w-[165px]">
              <Selector etiqueta="Zona" etiquetaOculta={!esMovil} value={zonaId} onChange={(e) => cambiar(setZonaId)(e.target.value)}>
                <option value="">Todas las zonas</option>
                {zonas.data?.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.nombre}
                  </option>
                ))}
                <option value="sin">Sin zona</option>
              </Selector>
            </div>
            {puedeAsignar && (
              <div className="w-[165px]">
                <Selector etiqueta="Preventista" etiquetaOculta={!esMovil} value={preventistaId} onChange={(e) => cambiar(setPreventistaId)(e.target.value)}>
                  <option value="">Todos los preventistas</option>
                  <option value="sin">Sin preventista</option>
                  {preventistas.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </Selector>
              </div>
            )}
            <div className="w-[175px]">
              <Selector etiqueta="Condición frente al IVA" etiquetaOculta={!esMovil} value={condicionIva} onChange={(e) => cambiar(setCondicionIva)(e.target.value as CondicionIva | '')}>
                <option value="">Cualquier condición</option>
                {CONDICIONES_IVA.map((c) => (
                  <option key={c} value={c}>
                    {ETIQUETA_CONDICION_IVA[c]}
                  </option>
                ))}
              </Selector>
            </div>
            {verCuenta && (
              <div className="w-[150px]">
                <Selector etiqueta="Deuda" etiquetaOculta={!esMovil} value={deuda} onChange={(e) => cambiar(setDeuda)(e.target.value as typeof deuda)}>
                  <option value="">Toda la deuda</option>
                  <option value="con_saldo">Con saldo</option>
                  <option value="vencida">Con deuda vencida</option>
                </Selector>
              </div>
            )}
            <div className="w-[120px]">
              <Selector etiqueta="Estado" etiquetaOculta={!esMovil} value={estado} onChange={(e) => cambiar(setEstado)(e.target.value as typeof estado)}>
                <option value="activos">Activos</option>
                <option value="inactivos">Inactivos</option>
                <option value="todos">Todos</option>
              </Selector>
            </div>
          </>
        }
        accion={tiene('comercios:gestionar') ? <BotonFlotante texto="Nuevo comercio" onClick={() => setCreando(true)} /> : undefined}
      />

      {puedeAsignar && (
        <div className="flex justify-end">
          <Boton variante="fantasma" className="h-9 px-3" onClick={() => setAsignandoZona(true)}>
            Asignar preventista por zona
          </Boton>
        </div>
      )}
      {asignandoZona && <AsignarPorZona onCerrar={() => setAsignandoZona(false)} />}

      {comercios.isError && <Alerta tipo="error">No se pudo cargar la lista de comercios. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {esMovil ? (
        <>
          {comercios.isLoading && <CargandoFilas />}
          {comercios.data && comercios.data.datos.length > 0 && (
            <ListaMovil etiqueta="Comercios">
              {comercios.data.datos.map((c) => {
                const vencido = c.cuenta ? Number(c.cuenta.vencido) : 0;
                const limite = c.cuenta?.limiteCredito ?? null;
                return (
                  <FilaMovil
                    key={c.id}
                    a={`/comercios/${c.id}`}
                    inicio={<Avatar nombre={c.nombre} tono={c.condicionIva === 'responsable_inscripto' ? 'acento' : 'suave'} />}
                    titulo={c.nombre}
                    subtitulo={esPreventista ? (c.zona?.nombre ?? 'Sin zona') : [c.zona?.nombre ?? 'Sin zona', IVA_CORTO[c.condicionIva], c.preventista?.nombre].filter(Boolean).join(' · ')}
                    etiquetas={
                      <>
                        {esPreventista && <span className="text-[12px]"><PedidosDelComercio v={visita(c.id)} limite={limiteSinPedir} /></span>}
                        {!c.activo && <Insignia>Inactivo</Insignia>}
                        {vencido > 0 && <Insignia tono="error">Vencido {formatearMoneda(vencido)}</Insignia>}
                      </>
                    }
                    final={c.cuenta ? (Number(c.cuenta.saldo) > 0 ? <span className={vencido > 0 ? 'text-error' : 'text-aviso'}>{formatearMoneda(c.cuenta.saldo)}</span> : <span className="text-exito">Al día</span>) : undefined}
                    finalDetalle={c.cuenta ? (Number(c.cuenta.saldo) > 0 ? 'debe' : limite === null || Number(limite) === 0 ? describirLimite(limite) : `límite ${describirLimite(limite)}`) : undefined}
                  />
                );
              })}
            </ListaMovil>
          )}
        </>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Comercios" className={verCuenta ? 'min-w-[900px]' : 'min-w-[620px]'}>
            <div role="row" className={`grid ${columnas} items-center gap-3.5 border-b border-linea py-2`}>
              <EncabezadoOrdenable etiqueta="Comercio" columna="nombre" orden={orden} direccion={direccion} onOrdenar={ordenar} />
              <span role="columnheader" className="text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">Zona</span>
              <span role="columnheader" className="text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">{esPreventista ? 'Pedidos' : 'Condición'}</span>
              {verCuenta && <EncabezadoOrdenable etiqueta="Deuda y crédito" columna="saldo" orden={orden} direccion={direccion} onOrdenar={ordenar} />}
              {verCuenta && <EncabezadoOrdenable etiqueta="Vencido" columna="vencido" orden={orden} direccion={direccion} onOrdenar={ordenar} />}
              <span role="columnheader" className="text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">Estado</span>
            </div>

            {comercios.isLoading && <CargandoFilas />}
            {comercios.data?.datos.map((c) => (
              <div
                role="row"
                key={c.id}
                className={`grid min-h-[62px] ${columnas} cursor-pointer items-center gap-3.5 border-b border-linea-2 py-2 hover:bg-suave-2/70`}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a')) navegar(`/comercios/${c.id}`);
                }}
              >
                <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                  <Link to={`/comercios/${c.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">
                    {c.nombre}
                  </Link>
                  <span className="truncate text-[11.5px] text-apagado">{[c.cuit, c.direccion].filter(Boolean).join(' · ') || 'Sin CUIT ni dirección'}</span>
                </div>
                <span role="cell" className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px] text-tinta-2">{c.zona?.nombre ?? <span className="text-apagado">Sin zona</span>}</span>
                  {c.preventista && !esPreventista && <span className="truncate text-[11.5px] text-apagado">{c.preventista.nombre}</span>}
                </span>
                <div role="cell" className="text-[12.5px]">
                  {esPreventista ? <PedidosDelComercio v={visita(c.id)} limite={limiteSinPedir} /> : <Insignia tono={TONO_IVA[c.condicionIva]}>{ETIQUETA_CONDICION_IVA[c.condicionIva]}</Insignia>}
                </div>
                {c.cuenta && (
                  <div role="cell">
                    <BarraCredito cuenta={c.cuenta} compacta />
                  </div>
                )}
                {c.cuenta && (
                  <div role="cell">
                    {Number(c.cuenta.vencido) > 0 ? <span className="text-[13.5px] font-semibold text-error">{formatearMoneda(c.cuenta.vencido)}</span> : <span className="text-[13px] text-apagado">—</span>}
                  </div>
                )}
                <div role="cell">{c.activo ? <Insignia tono="exito">Activo</Insignia> : <Insignia>Inactivo</Insignia>}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {comercios.data && comercios.data.datos.length === 0 && (
        <EstadoVacio icono="comercios" titulo={hayFiltros ? 'No hay comercios con esos filtros' : esPreventista ? 'Todavía no tenés comercios asignados' : 'Todavía no cargaste comercios'}>
          {hayFiltros ? 'Probá con otra búsqueda o sacá algún filtro.' : esPreventista ? 'El administrador te los asigna desde la ficha de cada comercio; te llega un aviso cuando lo hace.' : 'Creá el primero con el botón “Nuevo comercio”.'}
        </EstadoVacio>
      )}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />

      {creando && (
        <ComercioFormulario
          onCerrar={() => setCreando(false)}
          onGuardado={(nuevo) => {
            setCreando(false);
            navegar(`/comercios/${nuevo.id}`, { state: { aviso: `Creamos “${nuevo.nombre}”. Ahora podés darle acceso al sistema.` } });
          }}
        />
      )}
    </>
  );
}
