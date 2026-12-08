import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { miCuenta, misMovimientos, misPagos } from '../../api/cobranzas';
import { Alerta } from '../../componentes/Alerta';
import { listarFacturas } from '../../api/facturas';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { BotonPdf } from '../facturacion/FacturacionPagina';
import { VistaCuenta } from './VistaCuenta';

/** Cuenta corriente del propio comercio: lo que debe, sus pagos y sus movimientos. */
export function MiCuenta() {
  const [pagina, setPagina] = useState(1);
  const cuenta = useQuery({ queryKey: ['mi-cuenta'], queryFn: miCuenta });
  const movimientos = useQuery({ queryKey: ['mi-cuenta', 'movimientos', pagina], queryFn: () => misMovimientos(pagina) });
  const pagos = useQuery({ queryKey: ['mi-cuenta', 'pagos'], queryFn: misPagos });

  const facturas = useQuery({ queryKey: ['facturas', 'propias'], queryFn: () => listarFacturas({ limite: 10 }) });

  return (
    <>
      <Encabezado titulo="Mi cuenta" subtitulo="Lo que debés, tus pagos y el detalle de cada movimiento." />
      {cuenta.isError && <Alerta tipo="error">No se pudo cargar tu cuenta. Revisá tu conexión e intentá de nuevo.</Alerta>}
      {cuenta.data && (
        <VistaCuenta cuenta={cuenta.data} movimientos={movimientos.data} cargandoMovimientos={movimientos.isLoading} pagina={pagina} onPagina={setPagina} pagos={pagos.data?.datos}>
          {Number(cuenta.data.vencido) > 0 && <Alerta tipo="aviso">Tenés deuda vencida. Comunicate con la distribuidora para regularizarla: puede demorar la confirmación de tus próximos pedidos.</Alerta>}
        </VistaCuenta>
      )}
      <section aria-label="Mis facturas" className="flex flex-col rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
        <h2 className="m-0 mb-1 text-[15px] font-semibold">Mis facturas</h2>
        {facturas.data && facturas.data.datos.length === 0 && <p className="m-0 py-3 text-[13px] text-apagado">Todavía no hay facturas para descargar.</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {facturas.data?.datos.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] font-semibold">Factura {f.tipo} {f.numeroCompleto}</span>
                <span className="text-[11.5px] text-apagado">Pedido #{f.pedidoNumero} · {f.fechaEmision ? formatearFecha(f.fechaEmision) : ''}</span>
                {f.estado === 'anulada' && (
                  <span className="text-[11.5px] text-error">
                    Anulada{f.notaCredito ? ` con la nota de crédito ${f.tipo} ${f.notaCredito.numeroCompleto}` : ''}{f.motivoAnulacion ? ` · ${f.motivoAnulacion}` : ''}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-[13.5px] font-semibold ${f.estado === 'anulada' ? 'text-apagado line-through' : ''}`}>{formatearMoneda(f.importeTotal)}</span>
                <BotonPdf factura={f} />
                {f.estado === 'anulada' && f.notaCredito && <BotonPdf factura={f.notaCredito} comprobante="la nota de crédito" texto="Nota de crédito" />}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
