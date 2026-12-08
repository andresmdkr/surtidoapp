import { Link } from 'react-router';
import { describirPresentacion, formatearMoneda } from '../utilidades/formato';
import { Icono } from '../componentes/Icono';
import { SelectorCantidad } from '../componentes/PedidosUi';
import { calcularLinea, pesosACentavos } from '../utilidades/iva';
import { useCarrito } from './ContextoCarrito';
import { useQuitarAnimado } from './useQuitarAnimado';

/** Resumen del pedido que se está armando: aparece al costado del catálogo en pantallas grandes. */
export function PanelCarrito() {
  const { items, totales, cambiarCantidad, quitar } = useCarrito();
  const animado = useQuitarAnimado(quitar);
  return (
    <aside aria-label="Tu pedido" className="sticky top-0 hidden h-fit max-h-[calc(100dvh-8rem)] w-[320px] shrink-0 flex-col gap-3 overflow-y-auto rounded-tarjeta border border-linea bg-superficie p-4 shadow-suave xl:flex">
      <h2 className="m-0 flex items-center gap-2 text-[15px] font-semibold">
        <Icono nombre="pedidos" tamano={16} />
        Tu pedido
        {items.length > 0 && <span className="rounded-full bg-suave px-2 py-0.5 text-[11.5px] font-semibold text-tinta-2">{items.length}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="m-0 py-6 text-center text-[13px] text-apagado">Todavía no agregaste productos. Elegí los que necesites y los vas a ver acá.</p>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {items.map((i) => (
              <li key={i.productoId} className={`flex flex-col gap-1.5 py-2.5 ${animado.clase(i.productoId)}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12.5px] leading-snug font-medium">{i.nombre}</span>
                  <button type="button" onClick={() => animado.quitarAnimado(i.productoId)} aria-label={`Quitar ${i.nombre}`} className="shrink-0 text-apagado hover:text-error">
                    <Icono nombre="cerrar" tamano={14} grosor={2} />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <SelectorCantidad nombre={i.nombre} cantidad={i.cantidad} onCambiar={(n) => cambiarCantidad(i.productoId, n)} onQuitar={() => animado.quitarAnimado(i.productoId)} compacto />
                  <span className="text-[13px] font-semibold">{formatearMoneda(calcularLinea(pesosACentavos(i.precio), i.cantidad, i.alicuotaIva).subtotal / 100)}</span>
                </div>
                <span className="text-[11px] text-apagado">{describirPresentacion(i.unidadVenta, i.unidadesPorBulto)} · {formatearMoneda(i.precio)} c/u</span>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between border-t border-linea pt-3">
            <span className="text-[13px] text-tinta-3">Total (IVA incluido)</span>
            <strong className="text-[20px] tracking-[-0.02em]">{formatearMoneda(totales.total / 100)}</strong>
          </div>
          <Link to="/pedidos/nuevo" className="inline-flex h-10 w-full items-center justify-center rounded-chico bg-oscuro text-[13px] font-semibold text-white no-underline transition-colors hover:bg-oscuro-hover hover:text-white">
            Revisar y enviar
          </Link>
        </>
      )}
    </aside>
  );
}

/** Barra fija al pie con el total del pedido, para pantallas chicas. */
export function BarraCarrito() {
  const { items, totales } = useCarrito();
  if (items.length === 0) return null;
  return (
    <div className="sticky bottom-2 z-20 mt-2 max-lg:bottom-[calc(72px+env(safe-area-inset-bottom))] xl:hidden">
      <Link to="/pedidos/nuevo" className="flex items-center justify-between gap-3 rounded-tarjeta bg-oscuro px-4 py-3 text-white no-underline shadow-modal hover:bg-oscuro-hover hover:text-white">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold">
          <Icono nombre="pedidos" tamano={16} />
          Ver mi pedido · {totales.unidades} {totales.unidades === 1 ? 'unidad' : 'unidades'}
        </span>
        <span className="text-[15px] font-semibold">{formatearMoneda(totales.total / 100)}</span>
      </Link>
    </div>
  );
}
