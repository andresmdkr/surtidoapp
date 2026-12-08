import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listarCatalogo, type ProductoCatalogo } from '../../api/catalogo';
import { useCarrito } from '../../carrito/ContextoCarrito';
import { calcularLinea, pesosACentavos } from '../../utilidades/iva';
import { describirPresentacion, formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { Boton } from '../Boton';
import { IlustracionDeProducto } from '../IlustracionDeProducto';
import { Modal } from '../Modal';
import { Deslizable } from '../Deslizable';
import { SelectorCantidad } from '../PedidosUi';
import { paraElCarrito, PrecioCompacto, SelloOff, TarjetaDeProducto } from './TarjetaDeProducto';

interface Props {
  producto: ProductoCatalogo;
  puedePedir: boolean;
  onCerrar: () => void;
  /** Para pasar a otro producto sin cerrar (los «productos similares»). */
  onCambiar: (producto: ProductoCatalogo) => void;
}

const DISPONIBILIDAD = { disponible: 'Disponible', ultimas: 'Últimas unidades', sin_stock: 'Sin stock' } as const;

/**
 * Detalle de un producto: foto grande, precio (con el normal tachado si está en oferta, hasta cuándo y el precio sin
 * impuestos), productos similares para comparar y, abajo, la barra para elegir cuántos agregar.
 */
export function DetalleDeProducto({ producto, puedePedir, onCerrar, onCambiar }: Props) {
  const carrito = useCarrito();
  const enPedido = carrito.cantidadDe(producto.id);
  const [cantidad, setCantidad] = useState(Math.max(1, enPedido));
  const sinStock = producto.disponibilidad === 'sin_stock';
  const similares = useQuery({
    queryKey: ['catalogo', 'similares', producto.categoriaId],
    queryFn: () => listarCatalogo({ categoriaId: producto.categoriaId, limite: 13 }),
    enabled: producto.categoriaId !== null,
    staleTime: 60_000,
  });
  const otros = (similares.data?.datos ?? []).filter((p) => p.id !== producto.id).slice(0, 12);
  const total = calcularLinea(pesosACentavos(producto.precio), cantidad, producto.alicuotaIva).subtotal / 100;
  const totalNormal = producto.precioNormal ? calcularLinea(pesosACentavos(producto.precioNormal), cantidad, producto.alicuotaIva).subtotal / 100 : null;

  const confirmar = (): void => {
    if (enPedido > 0) carrito.cambiarCantidad(producto.id, cantidad);
    else carrito.agregar(paraElCarrito(producto), cantidad);
    onCerrar();
  };

  return (
    <Modal titulo={producto.nombre} etiqueta={producto.categoriaNombre ?? 'Producto'} onCerrar={onCerrar} ancho={560}>
      <div data-foco-inicial tabIndex={-1} className="-mt-1 flex aspect-[4/3] shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-suave outline-none">
        {producto.imagenUrl ? <img src={producto.imagenUrl} alt={producto.nombre} className="size-full object-contain" /> : <IlustracionDeProducto nombre={producto.nombre} conTexto />}
      </div>

      <div className="flex shrink-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SelloOff producto={producto} />
          <span className={`text-[12.5px] font-semibold ${producto.disponibilidad === 'disponible' ? 'text-exito' : producto.disponibilidad === 'ultimas' ? 'text-error' : 'text-apagado'}`}>{DISPONIBILIDAD[producto.disponibilidad]}</span>
        </div>
        <PrecioCompacto producto={producto} grande />
        {producto.ofertaHasta && <p className="m-0 text-[12.5px] font-semibold text-aviso">Oferta hasta el {formatearFecha(producto.ofertaHasta)}</p>}
        <p className="m-0 text-[13.5px] text-tinta-2">
          {describirPresentacion(producto.unidadVenta, producto.unidadesPorBulto)} · IVA incluido
        </p>
        <p className="m-0 text-[12.5px] text-apagado">Precio sin impuestos nacionales {formatearMoneda(producto.precioNeto)}</p>
        {producto.descripcion && <p className="m-0 mt-1 text-[13.5px] leading-relaxed text-tinta-2">{producto.descripcion}</p>}
        {producto.codigo && <p className="m-0 text-[12px] text-apagado">Código {producto.codigo}</p>}
      </div>

      {otros.length > 0 && (
        <section aria-label="Productos similares" className="flex shrink-0 flex-col gap-2">
          <h3 className="m-0 text-[16px] font-semibold">Compará productos similares</h3>
          <Deslizable className="-mx-5 scroll-pl-5 gap-3 px-5 pb-1">
            {otros.map((p) => (
              <TarjetaDeProducto key={p.id} producto={p} puedePedir={puedePedir} onAbrir={onCambiar} enCarrusel />
            ))}
          </Deslizable>
        </section>
      )}

      {puedePedir && (
        <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex flex-col gap-3 border-t border-linea bg-superficie px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {sinStock ? (
            <p className="m-0 text-center text-[13.5px] font-semibold text-error">Por ahora no hay stock de este producto.</p>
          ) : (
            <>
              <div className="flex items-end justify-between">
                <span className="text-[16px] font-semibold">Tu producto</span>
                <span className="flex flex-col items-end">
                  {totalNormal !== null && <s className="text-[12.5px] text-apagado">{formatearMoneda(totalNormal)}</s>}
                  <strong className="text-[20px] tracking-[-0.02em]">{formatearMoneda(total)}</strong>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <SelectorCantidad nombre={producto.nombre} cantidad={cantidad} onCambiar={setCantidad} />
                <Boton className="h-12 flex-1 bg-acento! text-[15px] hover:bg-acento-hover!" onClick={confirmar}>
                  {enPedido > 0 ? 'Actualizar pedido' : 'Agregar'}
                </Boton>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
