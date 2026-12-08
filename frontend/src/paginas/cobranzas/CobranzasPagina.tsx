import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ETIQUETA_MEDIO, listarDeudores, listarMisPagos, listarPagosRecientes, resumenCobranzas, type Deudor, type EstadoCuenta, type Pago } from '../../api/cobranzas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { Avatar, FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Variacion } from '../../componentes/Variacion';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { hoyArgentina } from '../../utilidades/dias';
import { formatearFecha, formatearFechaHora, formatearImporte, formatearMoneda } from '../../utilidades/formato';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { ModalAnularPago } from './ModalAnularPago';
import { ModalPago } from './ModalPago';

const LIMITE = 15;

type Pestana = EstadoCuenta | 'pagos';
const PESTANAS: { id: Pestana; texto: string; vacio: string }[] = [
  { id: 'deuda', texto: 'Con deuda', vacio: 'Cuando se entregue un pedido a crédito, el comercio aparece acá hasta que pague.' },
  { id: 'vencidos', texto: 'Vencidos', vacio: 'Ningún comercio tiene deuda vencida.' },
  { id: 'a_favor', texto: 'Saldo a favor', vacio: 'Ningún comercio pagó de más: no hay saldos a favor.' },
  { id: 'al_dia', texto: 'Al día', vacio: 'No hay comercios con saldo en cero.' },
  { id: 'pagos', texto: 'Pagos recientes', vacio: 'Todavía no se registraron pagos.' },
];

function Indicador({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: ReactNode; tono?: 'error' }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-3 sm:gap-1 sm:p-4">
      <span className="truncate text-[12px] text-apagado">{etiqueta}</span>
      <span className={`truncate text-[18px] font-semibold tracking-[-0.02em] sm:text-[22px] ${tono === 'error' ? 'text-error' : ''}`}>{valor}</span>
      {detalle && <span className="text-[12px] text-apagado">{detalle}</span>}
    </div>
  );
}

/** Últimos pagos registrados de todos los comercios, el más nuevo primero. */
function ListaDePagos({ pagos, cargando, onAnular }: { pagos: Pago[]; cargando: boolean; onAnular?: (pago: Pago) => void }) {
  return (
    <ul aria-label="Pagos recientes" className="m-0 -mx-4 flex list-none flex-col divide-y divide-linea-2 p-0 md:mx-0">
      {cargando && <CargandoFilas filas={5} />}
      {pagos.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 md:px-0">
          <div className="flex min-w-0 flex-col gap-0.5">
            <Link to={`/cobranzas/${p.comercio.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">{p.comercio.nombre}</Link>
            <span className="text-[12px] text-apagado">
              {formatearFechaHora(p.fecha)} · {ETIQUETA_MEDIO[p.medio]}{p.referencia ? ` · ${p.referencia}` : ''}{p.registradoPor ? ` · registró ${p.registradoPor}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {p.anulado && <Insignia tono="error">Anulado</Insignia>}
            <span className={`text-[14px] font-semibold ${p.anulado ? 'text-apagado line-through' : ''}`}>{formatearImporte(p.monto)}</span>
            {onAnular && !p.anulado && (
              <Boton variante="fantasma" className="h-8 px-3 text-error hover:bg-error-fondo" aria-label={`Anular el pago de ${formatearMoneda(p.monto, { centavos: true })} de ${p.comercio.nombre}`} onClick={() => onAnular(p)}>
                Anular
              </Boton>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Los cobros que registró la propia persona (el repartidor no ve las cuentas de los comercios): hoy y los de días anteriores. */
function MisCobros({ pagina, onPagina }: { pagina: number; onPagina: (p: number) => void }) {
  const mios = useQuery({ queryKey: ['cobranzas', 'mios', pagina], queryFn: () => listarMisPagos({ pagina, limite: LIMITE }), placeholderData: keepPreviousData });
  const hoy = hoyArgentina();
  const dia = (fecha: string): string => hoyArgentina(new Date(fecha));
  const lista = mios.data?.datos ?? [];
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
        <Indicador etiqueta="Cobrado hoy" valor={formatearImporte(mios.data?.cobradoHoy ?? 0)} />
        <Indicador etiqueta="Cobros de hoy" valor={String(mios.data?.cantidadHoy ?? 0)} />
      </div>
      {mios.isError && <Alerta tipo="error">No se pudieron cargar tus cobros. Revisá tu conexión e intentá de nuevo.</Alerta>}
      <section aria-label="Mis cobros" className="flex flex-col gap-1">
        <h2 className="m-0 text-[15px] font-semibold">Mis cobros</h2>
        <ul aria-label="Cobros que registré" className="m-0 -mx-4 flex list-none flex-col p-0 md:mx-0">
          {mios.isLoading && <CargandoFilas filas={4} />}
          {lista.map((p, i) => (
            <li key={p.id} className="flex flex-col">
              {(i === 0 || dia(lista[i - 1]!.fecha) !== dia(p.fecha)) && (
                <span className="px-4 pt-3 pb-1 text-[11.5px] font-semibold tracking-[0.05em] text-apagado uppercase md:px-0">{dia(p.fecha) === hoy ? 'Hoy' : formatearFecha(p.fecha)}</span>
              )}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-linea-2 px-4 py-3 md:px-0">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13.5px] font-semibold">{p.comercio.nombre}</span>
                  <span className="text-[12px] text-apagado">
                    {formatearFechaHora(p.fecha)} · {ETIQUETA_MEDIO[p.medio]}
                    {p.referencia ? ` · ${p.referencia}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {p.anulado && <Insignia tono="error">Anulado</Insignia>}
                  <span className={`text-[14px] font-semibold ${p.anulado ? 'text-apagado line-through' : ''}`}>{formatearImporte(p.monto)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {mios.data && lista.length === 0 && (
          <EstadoVacio icono="cobranzas" titulo="Todavía no registraste cobros">
            Cuando cobres en una entrega, o desde «Registrar pago», lo vas a ver acá.
          </EstadoVacio>
        )}
        {lista.length > 0 && <p className="m-0 text-[12px] text-apagado">Si te equivocaste en un cobro, avisale a la administración: solo ella puede anularlo.</p>}
      </section>
      <Paginacion pagina={pagina} limite={LIMITE} total={mios.data?.total ?? 0} onCambiar={onPagina} />
    </>
  );
}

/** Variación porcentual del mes contra el MISMO tramo del anterior (hasta el mismo día), con color ("▲ +12 % vs mes anterior al día 24"). */
function variacion(actual: string, anterior: string, diaDelMes: number): ReactNode {
  const a = Number(actual);
  const b = Number(anterior);
  if (b <= 0) return undefined;
  return <Variacion pct={Math.round(((a - b) / b) * 100)} contexto={`vs mes anterior al día ${diaDelMes}`} />;
}

/** Cobranzas: cuánto se cobró, cuánto falta cobrar y quiénes deben, con acceso rápido a registrar un pago. */
export function CobranzasPagina() {
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const veTodo = tiene('cuenta:ver_todas');
  const [pestana, setPestana] = useState<Pestana>('deuda');
  const [buscar, setBuscar] = useState('');
  const [pagina, setPagina] = useState(1);
  const [cobrando, setCobrando] = useState<{ comercio?: { id: number; nombre: string }; saldo?: string } | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; tipo: 'exito' | 'error'; pago?: Pago } | null>(null);
  const [anulando, setAnulando] = useState<Pago | null>(null);

  const verPagos = pestana === 'pagos';
  const filtros = { pagina, limite: LIMITE, estado: verPagos ? ('deuda' as const) : pestana, buscar: buscar.trim() || undefined };
  const resumen = useQuery({ queryKey: ['cobranzas', 'resumen'], queryFn: resumenCobranzas, enabled: veTodo });
  const deudores = useQuery({ queryKey: ['cobranzas', 'deudores', filtros], queryFn: () => listarDeudores(filtros), enabled: veTodo && !verPagos, placeholderData: keepPreviousData });
  const pagos = useQuery({ queryKey: ['cobranzas', 'pagos-recientes', pagina], queryFn: () => listarPagosRecientes({ pagina, limite: LIMITE }), enabled: veTodo && verPagos, placeholderData: keepPreviousData });
  const textoVacio = PESTANAS.find((p) => p.id === pestana)!.vacio;

  const esMovil = useEsMovil();
  const puedeCobrar = tiene('pagos:registrar');
  const accionCobrar = (d?: Deudor) => (
    <Boton variante={d ? 'secundario' : 'primario'} className={d ? 'h-8 px-3 whitespace-nowrap' : ''} aria-label={d ? `Registrar pago de ${d.nombre}` : undefined} onClick={() => setCobrando(d ? { comercio: { id: d.id, nombre: d.nombre }, saldo: d.saldo } : {})}>
      Registrar pago
    </Boton>
  );

  return (
    <>
      <Encabezado titulo="Cobranzas" subtitulo="Pagos, cuenta corriente y deudas vencidas." />
      {puedeCobrar && (esMovil ? <BotonFlotante texto="Registrar pago" onClick={() => setCobrando({})} /> : <div>{accionCobrar()}</div>)}
      {aviso && (
        <Alerta tipo={aviso.tipo} accion={aviso.pago && tiene('pagos:anular') ? <Boton variante="secundario" className="h-8 px-3 whitespace-nowrap" aria-label="Anular el pago recién registrado" onClick={() => setAnulando(aviso.pago!)}>Anular pago</Boton> : undefined}>
          {aviso.texto}
        </Alerta>
      )}

      {!veTodo && puedeCobrar && <MisCobros pagina={pagina} onPagina={setPagina} />}

      {veTodo && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
            <Indicador etiqueta="Cobrado este mes" valor={formatearMoneda(resumen.data?.cobradoMes ?? 0)} detalle={resumen.data ? variacion(resumen.data.cobradoMes, resumen.data.cobradoMesAnteriorAlDia, resumen.data.diaDelMes) : undefined} />
            <Indicador etiqueta="A cobrar (en plazo)" valor={formatearMoneda(resumen.data?.aCobrar ?? 0)} detalle={resumen.data ? `${resumen.data.comerciosConDeuda} comercios con deuda` : undefined} />
            <Indicador etiqueta="Vencido" valor={formatearMoneda(resumen.data?.vencido ?? 0)} tono={Number(resumen.data?.vencido ?? 0) > 0 ? 'error' : undefined} detalle={resumen.data ? `${resumen.data.comerciosVencidos} comercios con deuda vencida` : undefined} />
            <Indicador etiqueta="A favor de comercios" valor={formatearMoneda(resumen.data?.aFavor ?? 0)} detalle={resumen.data ? `${resumen.data.comerciosAFavor} ${resumen.data.comerciosAFavor === 1 ? 'comercio pagó' : 'comercios pagaron'} de más` : undefined} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Pestanas etiqueta="Estado de las cuentas" pestanas={PESTANAS} activa={pestana} onCambiar={(id) => { setPestana(id); setPagina(1); }} />
            {!verPagos && <input type="search" aria-label="Buscar comercio" placeholder="Buscar comercio…" value={buscar} onChange={(e) => { setBuscar(e.target.value); setPagina(1); }} className="h-11 w-full rounded-chico border border-borde bg-suave-2 px-3.5 text-[14.5px] focus:border-acento focus:bg-superficie focus:outline-none focus:ring-3 focus:ring-acento/15 md:h-9 md:w-56 md:bg-superficie md:text-[13px]" />}
          </div>

          {(verPagos ? pagos.isError : deudores.isError) && <Alerta tipo="error">No se pudieron cargar las cobranzas. Revisá tu conexión e intentá de nuevo.</Alerta>}

          {verPagos ? (
            <ListaDePagos pagos={pagos.data?.datos ?? []} cargando={pagos.isLoading} {...(tiene('pagos:anular') ? { onAnular: setAnulando } : {})} />
          ) : esMovil ? (
            <>
              {deudores.isLoading && <CargandoFilas filas={5} />}
              {deudores.data && deudores.data.datos.length > 0 && (
                <ListaMovil etiqueta="Comercios con deuda">
                  {deudores.data.datos.map((d) => {
                    const saldo = Number(d.saldo);
                    return (
                      <FilaMovil
                        key={d.id}
                        a={`/cobranzas/${d.id}`}
                        ariaLabel={`Ver la cuenta de ${d.nombre}`}
                        inicio={<Avatar nombre={d.nombre} />}
                        titulo={d.nombre}
                        subtitulo={`${d.zona ?? 'Sin zona'}${d.ultimoPago ? ` · pagó el ${formatearFecha(d.ultimoPago)}` : ' · sin pagos'}`}
                        etiquetas={
                          Number(d.vencido) > 0 ? <Insignia tono="error">Vencido {formatearMoneda(d.vencido)}{d.diasAtraso > 0 ? ` · ${d.diasAtraso} ${d.diasAtraso === 1 ? 'día' : 'días'}` : ''}</Insignia> : undefined
                        }
                        final={saldo < 0 ? <span className="text-exito">{formatearMoneda(Math.abs(saldo))}</span> : saldo === 0 ? 'Al día' : formatearMoneda(d.saldo)}
                        finalDetalle={saldo < 0 ? 'a favor' : saldo > 0 ? 'debe' : undefined}
                      />
                    );
                  })}
                </ListaMovil>
              )}
            </>
          ) : (
          <div>
            <div role="table" aria-label="Comercios con deuda">
              <div role="row" className="hidden grid-cols-[minmax(0,1fr)_110px_120px_110px_260px] gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase md:grid">
                <span role="columnheader">Comercio</span>
                <span role="columnheader" className="text-right">Saldo</span>
                <span role="columnheader" className="text-right">Vencido</span>
                <span role="columnheader">Último pago</span>
                <span role="columnheader" className="sr-only">Acciones</span>
              </div>
              {deudores.isLoading && <CargandoFilas filas={5} />}
              {deudores.data?.datos.map((d) => (
                <div role="row" key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1.5 border-b border-linea-2 py-3 md:h-[62px] md:grid-cols-[minmax(0,1fr)_110px_120px_110px_260px] md:py-0">
                  <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                    <Link to={`/cobranzas/${d.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">{d.nombre}</Link>
                    <span className="truncate text-[11.5px] text-apagado">{d.zona ?? 'Sin zona'}{d.diasAtraso > 0 ? ` · vencida hace ${d.diasAtraso} ${d.diasAtraso === 1 ? 'día' : 'días'}` : ''}</span>
                  </div>
                  <span role="cell" className="text-right text-[13.5px] font-semibold md:order-none">
                    {Number(d.saldo) < 0 ? <span className="text-exito">{formatearMoneda(Math.abs(Number(d.saldo)))} a favor</span> : Number(d.saldo) === 0 ? <span className="font-normal text-apagado">Al día</span> : formatearMoneda(d.saldo)}
                  </span>
                  <span role="cell" className="text-right text-[13.5px] md:order-none">{Number(d.vencido) > 0 ? <Insignia tono="error">{formatearMoneda(d.vencido)}</Insignia> : <span className="text-apagado">—</span>}</span>
                  <span role="cell" className="text-[12.5px] text-apagado">{d.ultimoPago ? formatearFecha(d.ultimoPago) : 'Sin pagos'}</span>
                  <div role="cell" className="col-span-2 flex items-center justify-end gap-2 md:col-span-1">
                    {puedeCobrar && accionCobrar(d)}
                    <Link to={`/cobranzas/${d.id}`} aria-label={`Ver la cuenta de ${d.nombre}`} className="text-[12.5px] font-semibold whitespace-nowrap">Ver cuenta</Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}

          {!verPagos && deudores.data && deudores.data.datos.length === 0 && (
            <EstadoVacio icono="cobranzas" titulo="No hay comercios en esta situación">
              {buscar ? 'Probá con otra búsqueda.' : textoVacio}
            </EstadoVacio>
          )}
          {verPagos && pagos.data && pagos.data.datos.length === 0 && (
            <EstadoVacio icono="cobranzas" titulo="Todavía no hay pagos">
              {textoVacio}
            </EstadoVacio>
          )}
          <Paginacion pagina={pagina} limite={LIMITE} total={(verPagos ? pagos.data?.total : deudores.data?.total) ?? 0} onCambiar={setPagina} />
        </>
      )}

      {cobrando && (
        <ModalPago
          {...(cobrando.comercio ? { comercio: cobrando.comercio } : {})}
          {...(cobrando.saldo ? { saldoSugerido: cobrando.saldo } : {})}
          onCerrar={() => setCobrando(null)}
          onRegistrado={async ({ pago, cuenta }) => {
            setCobrando(null);
            setAviso({ tipo: 'exito', pago, texto: `Pago de ${formatearMoneda(pago.monto, { centavos: true })} de ${cuenta.comercio.nombre} registrado. ${Number(cuenta.saldo) < 0 ? `Quedó ${formatearMoneda(Math.abs(Number(cuenta.saldo)), { centavos: true })} a favor.` : `Saldo actual: ${formatearMoneda(cuenta.saldo, { centavos: true })}.`}` });
            await Promise.all(['cobranzas', 'comercios'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
          }}
        />
      )}

      {anulando && (
        <ModalAnularPago
          pago={anulando}
          onCerrar={() => setAnulando(null)}
          onAnulado={async () => {
            setAnulando(null);
            setAviso({ tipo: 'exito', texto: 'Pago anulado. La deuda que cubría volvió a quedar pendiente.' });
            await Promise.all(['cobranzas', 'comercios', 'pedidos'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
          }}
          onError={(mensaje) => {
            setAnulando(null);
            setAviso({ tipo: 'error', texto: mensaje });
            void Promise.all(['cobranzas', 'comercios'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
          }}
        />
      )}
    </>
  );
}
