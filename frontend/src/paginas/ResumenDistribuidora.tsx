import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { resumenCobranzas } from '../api/cobranzas';
import { listarPedidos } from '../api/pedidos';
import { obtenerReporte, resumenVentas, type ResumenVentas } from '../api/reportes';
import { useAuth } from '../auth/ContextoAuth';
import { Alerta } from '../componentes/Alerta';
import { ResumenDelDia } from '../componentes/ResumenDelDia';
import { GraficoBarras } from '../componentes/GraficoBarras';
import { Variacion } from '../componentes/Variacion';
import { ChipFecha, EstadoPedidoTexto } from '../componentes/PedidosUi';
import { formatearMillones, formatearMoneda } from '../utilidades/formato';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function Indicador({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: ReactNode; tono?: 'exito' | 'error' | 'aviso' }) {
  const color = tono === 'exito' ? 'text-exito' : tono === 'error' ? 'text-error' : tono === 'aviso' ? 'text-aviso' : '';
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-3 sm:gap-1 sm:p-4">
      <span className="truncate text-[12px] text-apagado">{etiqueta}</span>
      <span className={`truncate text-[19px] font-semibold tracking-[-0.02em] sm:text-[24px] ${color}`}>{valor}</span>
      {detalle && <span className="text-[12px] text-apagado">{detalle}</span>}
    </div>
  );
}

/** Último día de un mes 'aaaa-mm' (para pedir el reporte de ese mes). */
function ultimoDia(mes: string): string {
  const [anio, numero] = mes.split('-').map(Number) as [number, number];
  return `${mes}-${String(new Date(Date.UTC(anio, numero, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Resumen de un mes del gráfico: ventas, pedidos, ticket promedio, variación y lo más vendido por producto, zona y comercio. */
function DetalleDelMes({ mes, ventas }: { mes: string; ventas: ResumenVentas }) {
  const rango = { desde: `${mes}-01`, hasta: ultimoDia(mes) };
  const totales = useQuery({ queryKey: ['reportes', 'mes', mes, 'ventas'], queryFn: () => obtenerReporte('ventas', { ...rango, agrupar: 'mes' }) });
  const productos = useQuery({ queryKey: ['reportes', 'mes', mes, 'productos'], queryFn: () => obtenerReporte('productos', { ...rango, limite: 5 }) });
  const zonas = useQuery({ queryKey: ['reportes', 'mes', mes, 'zonas'], queryFn: () => obtenerReporte('zonas', rango) });
  const comercios = useQuery({ queryKey: ['reportes', 'mes', mes, 'comercios'], queryFn: () => obtenerReporte('comercios', { ...rango, limite: 5 }) });

  const indice = ventas.ventasPorMes.findIndex((m) => m.mes === mes);
  const total = Number(ventas.ventasPorMes[indice]?.total ?? 0);
  const anterior = indice > 0 ? Number(ventas.ventasPorMes[indice - 1]?.total ?? 0) : 0;
  const pct = anterior > 0 ? Math.round(((total - anterior) / anterior) * 1000) / 10 : null;
  const fila = totales.data?.filas[0];
  const largo = MESES_LARGOS[Number(mes.slice(5, 7)) - 1]!;
  const nombreMes = `${largo.charAt(0).toUpperCase()}${largo.slice(1)} de ${mes.slice(0, 4)}`;
  const error = totales.isError || productos.isError || zonas.isError || comercios.isError;

  return (
    <div role="region" aria-label={`Resumen de ${nombreMes}`} className="anim-entra flex flex-col gap-4 border-t border-linea pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-[14px] font-semibold">{nombreMes}</h3>
        <Link to="/reportes" className="text-[12.5px] font-semibold">Ver reportes →</Link>
      </div>
      {error && <Alerta tipo="error">No se pudo cargar el resumen de ese mes.</Alerta>}
      {totales.data && total === 0 && !error && <p className="m-0 text-[13px] text-apagado">No hubo ventas entregadas en este mes.</p>}
      <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Ventas', formatearMoneda(total)],
          ['Pedidos entregados', String(fila?.pedidos ?? '—')],
          ['Ticket promedio', fila ? formatearMoneda(String(fila.ticket ?? 0)) : '—'],
          ['Vs. mes anterior', pct === null ? '—' : <Variacion key="v" pct={pct} />],
        ].map(([etiqueta, valor]) => (
          <div key={etiqueta as string} className="flex flex-col gap-0.5 rounded-chico bg-suave-2 px-3 py-2.5">
            <dt className="text-[11.5px] text-apagado">{etiqueta}</dt>
            <dd className="m-0 text-[16px] font-semibold">{valor}</dd>
          </div>
        ))}
      </dl>
      {total > 0 && (
        <div className="grid gap-5 md:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h4 className="m-0 text-[12.5px] font-semibold text-tinta-2">Más vendidos</h4>
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
              {productos.data?.filas.map((p) => (
                <li key={String(p.nombre)} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{String(p.nombre)}</span>
                  <span className="shrink-0 text-apagado">{String(p.unidades)} u.</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h4 className="m-0 text-[12.5px] font-semibold text-tinta-2">Por zona</h4>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
              {zonas.data?.filas.map((z) => (
                <li key={String(z.zona)} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{String(z.zona)}</span>
                  <span className="shrink-0 text-apagado">{String(z.porcentaje).replace('.', ',')} % · {formatearMillones(String(z.total))}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h4 className="m-0 text-[12.5px] font-semibold text-tinta-2">Mejores comercios</h4>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
              {comercios.data?.filas.map((c) => (
                <li key={String(c.nombre)} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{String(c.nombre)}</span>
                  <span className="shrink-0 text-apagado">{formatearMillones(String(c.total))}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/** Resumen de la distribuidora: ventas del mes, ventas por mes, pedidos por confirmar y cobrado / a cobrar / vencido. */
export function ResumenDistribuidora() {
  const { tiene } = useAuth();
  const [mesElegido, setMesElegido] = useState<string | null>(null);
  const ventas = useQuery({ queryKey: ['reportes', 'resumen'], queryFn: resumenVentas, refetchInterval: 120_000 });
  const cobranzas = useQuery({ queryKey: ['cobranzas', 'resumen'], queryFn: resumenCobranzas, enabled: tiene('cuenta:ver_todas') });
  const porConfirmar = useQuery({ queryKey: ['pedidos', { resumen: true }], queryFn: () => listarPedidos({ estado: 'pendiente,revisar', limite: 5 }) });

  if (ventas.isError) return <Alerta tipo="error">No se pudo cargar el resumen. Revisá tu conexión e intentá de nuevo.</Alerta>;
  const v = ventas.data;
  const c = cobranzas.data;
  const mesActual = v ? Number(v.mes.desde.slice(5, 7)) : new Date().getMonth() + 1;
  const variacion = v?.variacionPct;

  return (
    <>
      {tiene('reportes:ver') && <ResumenDelDia />}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
        <Indicador
          etiqueta={`Ventas de ${MESES_LARGOS[mesActual - 1]}`}
          valor={formatearMoneda(v?.ventasMes ?? 0)}
          detalle={variacion === null || variacion === undefined ? (v ? `${v.pedidosMes} pedidos entregados` : undefined) : <Variacion pct={variacion} contexto={`vs mes anterior al día ${v?.diaDelMes}`} />}
        />
        <Indicador etiqueta="Cobrado este mes" valor={formatearMoneda(c?.cobradoMes ?? 0)} detalle={c ? `${c.comerciosConDeuda} comercios con deuda` : undefined} />
        <Indicador etiqueta="A cobrar (en plazo)" valor={formatearMoneda(c?.aCobrar ?? 0)} tono="aviso" />
        <Indicador etiqueta="Vencido" valor={formatearMoneda(c?.vencido ?? 0)} tono={Number(c?.vencido ?? 0) > 0 ? 'error' : undefined} detalle={c ? `${c.comerciosVencidos} comercios` : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-label="Ventas por mes" className="flex min-w-0 flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h2 className="m-0 text-[15px] font-semibold whitespace-nowrap">Ventas por mes</h2>
            {mesElegido ? (
              <button type="button" onClick={() => setMesElegido(null)} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento">Quitar selección</button>
            ) : (
              <span className="text-[12px] text-apagado">Tocá un mes para ver su resumen</span>
            )}
          </div>
          {v && (
            <GraficoBarras
              titulo="Ventas por mes"
              onSeleccionar={(i) => setMesElegido((actual) => (actual === v.ventasPorMes[i]!.mes ? null : v.ventasPorMes[i]!.mes))}
              barras={v.ventasPorMes.map((m, i) => ({
                etiqueta: MESES[i]!,
                valor: Number(m.total),
                descripcion: `${MESES[i]}: ${formatearMoneda(m.total)}`,
                destacada: i + 1 === mesActual,
                seleccionada: m.mes === mesElegido,
                deshabilitada: i + 1 > mesActual,
              }))}
            />
          )}
          {v && mesElegido && <DetalleDelMes mes={mesElegido} ventas={v} />}
        </section>

        <section aria-label="Ventas por zona" className="flex min-w-0 flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 className="m-0 text-[15px] font-semibold">Ventas por zona</h2>
          {v && v.porZona.length === 0 && <p className="m-0 text-[13px] text-apagado">Todavía no hay ventas este mes.</p>}
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {v?.porZona.map((z) => (
              <li key={z.zona} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="font-medium">{z.zona}</span>
                  <span className="text-apagado">{String(z.porcentaje).replace('.', ',')} % · {formatearMillones(z.total)}</span>
                </div>
                <div className="h-2 rounded-full bg-suave" role="img" aria-label={`${z.zona}: ${z.porcentaje} % de las ventas`}>
                  <div className="h-2 rounded-full bg-acento" style={{ width: `${Math.max(2, z.porcentaje)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-label="Pedidos por confirmar" className="flex min-w-0 flex-col gap-1 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="m-0 text-[15px] font-semibold">Pedidos por confirmar</h2>
            <Link to="/pedidos" className="text-[12.5px] font-semibold">Ver todos →</Link>
          </div>
          {porConfirmar.data && porConfirmar.data.datos.length === 0 && <p className="m-0 py-3 text-[13px] text-apagado">No hay pedidos esperando: está todo al día.</p>}
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {porConfirmar.data?.datos.map((p) => (
              <li key={p.id} className="flex items-center gap-3.5 py-2.5">
                <ChipFecha fecha={p.fechaEntrega} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Link to={`/pedidos/${p.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">{p.comercio.nombre}</Link>
                  <span className="text-[11.5px] text-apagado">#{p.numero}{p.comercio.zona ? ` · ${p.comercio.zona}` : ''}</span>
                </div>
                <span className="hidden sm:block"><EstadoPedidoTexto estado={p.estado} /></span>
                <span className="text-[13.5px] font-semibold">{formatearMoneda(p.total)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Productos más vendidos" className="flex min-w-0 flex-col gap-1 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 className="m-0 text-[15px] font-semibold">Más vendidos del mes</h2>
          {v && v.topProductos.length === 0 && <p className="m-0 py-3 text-[13px] text-apagado">Todavía no hay ventas este mes.</p>}
          <ol className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {v?.topProductos.map((p, i) => (
              <li key={p.nombre} className="flex items-center gap-3 py-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-suave text-[11.5px] font-semibold">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.nombre}</span>
                <span className="text-[12px] text-apagado">{p.unidades} u.</span>
                <span className="text-[13px] font-semibold">{formatearMillones(p.importe)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
