import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ETIQUETA_MEDIO, type CuentaComercio, type Movimiento, type Pago } from '../../api/cobranzas';
import type { Pagina } from '../../api/comun';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { Paginacion } from '../../componentes/Paginacion';
import { formatearFecha, formatearFechaHora, formatearImporte, formatearMoneda } from '../../utilidades/formato';

function Dato({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: string; tono?: 'error' | 'exito' }) {
  return (
    <div className="flex flex-col gap-1 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-4">
      <span className="text-[12px] text-apagado">{etiqueta}</span>
      <span className={`text-[22px] font-semibold tracking-[-0.02em] ${tono === 'error' ? 'text-error' : tono === 'exito' ? 'text-exito' : ''}`}>{valor}</span>
      {detalle && <span className="text-[12px] text-apagado">{detalle}</span>}
    </div>
  );
}

const ORIGEN: Record<Movimiento['origen'], string> = {
  pedido: 'Pedido entregado',
  pago: 'Pago',
  anulacion_pago: 'Pago anulado',
  nota_credito: 'Nota de crédito',
  ajuste: 'Ajuste',
};

interface Props {
  cuenta: CuentaComercio;
  movimientos: Pagina<Movimiento> | undefined;
  cargandoMovimientos: boolean;
  pagina: number;
  onPagina: (pagina: number) => void;
  pagos: Pago[] | undefined;
  /** Si se indica, cada pago vigente muestra el botón "Anular". */
  onAnular?: (pago: Pago) => void;
  /** Contenido extra bajo los datos (por ejemplo, un aviso). */
  children?: ReactNode;
}

/** Cuenta corriente de un comercio: saldo, deudas pendientes, libro de movimientos y pagos. La usan la distribuidora y el propio comercio. */
export function VistaCuenta({ cuenta, movimientos, cargandoMovimientos, pagina, onPagina, pagos, onAnular, children }: Props) {
  const saldo = Number(cuenta.saldo);
  const vencido = Number(cuenta.vencido);
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <Dato etiqueta={saldo < 0 ? 'Saldo a favor' : 'Saldo (lo que debe)'} valor={formatearImporte(Math.abs(saldo))} tono={saldo < 0 ? 'exito' : undefined} />
        <Dato etiqueta="Deuda vencida" valor={formatearImporte(vencido)} tono={vencido > 0 ? 'error' : undefined} detalle={vencido > 0 ? 'Corresponde regularizarla' : 'Sin deuda vencida'} />
        <Dato
          etiqueta="Límite de crédito"
          valor={cuenta.limiteCredito === null ? 'Sin tope' : Number(cuenta.limiteCredito) === 0 ? 'Solo contado' : formatearMoneda(cuenta.limiteCredito)}
          detalle={cuenta.creditoDisponible !== null && Number(cuenta.limiteCredito) > 0 ? `Disponible: ${formatearMoneda(cuenta.creditoDisponible)}` : undefined}
        />
      </div>
      {children}

      <section aria-label="Deudas pendientes" className="flex flex-col rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
        <h2 className="m-0 mb-1 text-[15px] font-semibold">Deudas pendientes</h2>
        {cuenta.deudas.length === 0 ? (
          <p className="m-0 py-3 text-[13px] text-apagado">No hay deudas pendientes.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {cuenta.deudas.map((d) => (
              <li key={d.movimientoId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  {d.pedidoNumero && d.pedidoId ? (
                    <Link to={`/pedidos/${d.pedidoId}`} className="text-[14.5px] font-semibold text-enlace no-underline hover:text-enlace-hover hover:underline lg:text-[13.5px]">
                      Pedido #{d.pedidoNumero}
                    </Link>
                  ) : (
                    <span className="text-[13.5px] font-semibold">{d.pedidoNumero ? `Pedido #${d.pedidoNumero}` : (d.concepto ?? 'Ajuste')}</span>
                  )}
                  <span className="text-[12px] text-apagado">
                    {d.fechaVencimiento ? `Vence el ${formatearFecha(d.fechaVencimiento)}` : 'Sin vencimiento'}
                    {d.pendiente !== d.importe && ` · de ${formatearImporte(d.importe)}`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {d.vencida && <Insignia tono="error">Vencida hace {d.diasAtraso} {d.diasAtraso === 1 ? 'día' : 'días'}</Insignia>}
                  <span className="text-[14px] font-semibold">{formatearImporte(d.pendiente)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Movimientos" className="flex min-w-0 flex-col rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 className="m-0 mb-1 text-[15px] font-semibold">Movimientos</h2>
          {cargandoMovimientos && !movimientos && <CargandoFilas filas={4} />}
          {movimientos && movimientos.datos.length === 0 && <p className="m-0 py-3 text-[13px] text-apagado">Todavía no hay movimientos.</p>}
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {movimientos?.datos.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-semibold">
                    {m.origen === 'pedido' && m.pedidoNumero && m.pedidoId ? (
                      <Link to={`/pedidos/${m.pedidoId}`} className="text-enlace no-underline hover:text-enlace-hover hover:underline">
                        Pedido #{m.pedidoNumero}
                      </Link>
                    ) : m.origen === 'pedido' && m.pedidoNumero ? (
                      `Pedido #${m.pedidoNumero}`
                    ) : (
                      ORIGEN[m.origen]
                    )}
                    {m.medio && <span className="font-normal text-apagado"> · {ETIQUETA_MEDIO[m.medio]}</span>}
                  </span>
                  <span className="text-[11.5px] text-apagado">{formatearFechaHora(m.fecha)}</span>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className={`text-[13.5px] font-semibold ${m.tipo === 'credito' ? 'text-exito' : ''}`}>
                    {m.tipo === 'credito' ? '−' : '+'}
                    {formatearImporte(m.importe)}
                  </span>
                  <span className="text-[11.5px] text-apagado">Saldo {formatearImporte(m.saldoResultante)}</span>
                </div>
              </li>
            ))}
          </ul>
          {movimientos && <Paginacion pagina={pagina} limite={movimientos.limite} total={movimientos.total} onCambiar={onPagina} />}
        </section>

        <section aria-label="Pagos" className="flex min-w-0 flex-col rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 className="m-0 mb-1 text-[15px] font-semibold">Pagos registrados</h2>
          {pagos && pagos.length === 0 && <p className="m-0 py-3 text-[13px] text-apagado">Todavía no hay pagos.</p>}
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {pagos?.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className={`text-[13px] font-semibold ${p.anulado ? 'text-apagado line-through' : ''}`}>
                    {formatearImporte(p.monto)} · {ETIQUETA_MEDIO[p.medio]}
                  </span>
                  <span className="truncate text-[11.5px] text-apagado">
                    {formatearFechaHora(p.fecha)}
                    {p.referencia ? ` · ${p.referencia}` : ''}
                    {p.registradoPor ? ` · ${p.registradoPor}` : ''}
                  </span>
                  {p.anulado && <span className="text-[11.5px] text-error">Anulado: {p.motivoAnulacion}</span>}
                </div>
                {onAnular && !p.anulado && (
                  <Boton variante="fantasma" className="h-8 px-3 text-error hover:bg-error-fondo" aria-label={`Anular el pago de ${formatearMoneda(p.monto, { centavos: true })}`} onClick={() => onAnular(p)}>
                    Anular
                  </Boton>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
