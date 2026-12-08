import type { ProductoCatalogo } from '../../api/catalogo';
import type { ProductoParaCarrito } from '../../carrito/ContextoCarrito';
import { useCarrito } from '../../carrito/ContextoCarrito';
import { describirPresentacion, formatearMoneda } from '../../utilidades/formato';
import { Icono } from '../Icono';
import { ImagenDeProducto } from '../IlustracionDeProducto';
import { SelectorCantidad } from '../PedidosUi';
import { descuentoDe } from '../Oferta';

/** Lo que el carrito guarda de un producto del catálogo. */
export function paraElCarrito(p: ProductoCatalogo): ProductoParaCarrito {
  return {
    productoId: p.id,
    nombre: p.nombre,
    codigo: p.codigo,
    imagenUrl: p.imagenUrl,
    unidadVenta: p.unidadVenta,
    unidadesPorBulto: p.unidadesPorBulto,
    precio: p.precio,
    alicuotaIva: p.alicuotaIva,
    disponibilidad: p.disponibilidad,
  };
}

/** Sello azul «15% DTO» sobre la foto de un producto en oferta. */
export function SelloOff({ producto }: { producto: ProductoCatalogo }) {
  if (!producto.precioNormal) return null;
  return <span className="rounded-[6px] bg-acento px-2 py-1 text-[11.5px] leading-none font-bold tracking-wide text-white">{descuentoDe(producto.precioNormal, producto.precio)}% DTO</span>;
}

/** Precio de la tarjeta: el de hoy en grande y, si hay oferta, el normal tachado al lado. */
export function PrecioCompacto({ producto, grande = false }: { producto: ProductoCatalogo; grande?: boolean }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className={`${grande ? 'text-[24px]' : 'text-[16px]'} font-bold tracking-[-0.02em] text-tinta`}>
        <span className="sr-only">{producto.precioNormal ? 'Precio de oferta ' : 'Precio '}</span>
        {formatearMoneda(producto.precio)}
      </span>
      {producto.precioNormal && (
        <s aria-label={`Precio normal ${formatearMoneda(producto.precioNormal)}`} className={`${grande ? 'text-[15px]' : 'text-[12.5px]'} text-apagado`}>
          {formatearMoneda(producto.precioNormal)}
        </s>
      )}
    </span>
  );
}

interface Props {
  producto: ProductoCatalogo;
  /** Solo el comercio puede sumar al pedido. */
  puedePedir: boolean;
  onAbrir: (producto: ProductoCatalogo) => void;
  /** Tarjeta angosta para los carruseles (con ancho fijo y que se acomoda al deslizar). */
  enCarrusel?: boolean;
}

/**
 * Producto del catálogo al estilo de las apps de pedidos: foto grande sobre fondo claro, sello de oferta, un botón «+»
 * redondo sobre la foto (que pasa a ser un contador al sumarlo) y debajo el nombre y el precio. Tocar la foto o el nombre
 * abre el detalle.
 */
export function TarjetaDeProducto({ producto, puedePedir, onAbrir, enCarrusel = false }: Props) {
  const carrito = useCarrito();
  const cantidad = carrito.cantidadDe(producto.id);
  const sinStock = producto.disponibilidad === 'sin_stock';
  return (
    <li className={`relative flex flex-col gap-2 ${enCarrusel ? 'w-[158px] shrink-0 snap-start sm:w-[190px]' : ''}`}>
      <div className={`relative aspect-square overflow-hidden rounded-[18px] bg-suave transition-shadow ${cantidad > 0 ? 'ring-2 ring-acento' : ''}`}>
        <button type="button" onClick={() => onAbrir(producto)} aria-label={`Ver ${producto.nombre}`} className={`absolute inset-0 flex cursor-pointer items-center justify-center border-0 bg-transparent p-0 ${sinStock ? 'opacity-50' : ''}`}>
          <ImagenDeProducto url={producto.imagenUrl} nombre={producto.nombre} conTexto />
        </button>
        <span className="pointer-events-none absolute top-2 left-2 flex flex-col items-start gap-1">
          <SelloOff producto={producto} />
          {sinStock && <span className="rounded-full bg-oscuro px-2.5 py-1 text-[11px] leading-none font-semibold text-white">Sin stock</span>}
          {producto.disponibilidad === 'ultimas' && <span className="rounded-full bg-error-fondo px-2.5 py-1 text-[11px] leading-none font-semibold text-error">Últimas unidades</span>}
        </span>
        {puedePedir && !sinStock && (
          <div className="absolute right-2 bottom-2">
            {cantidad === 0 ? (
              <button
                type="button"
                aria-label={`Agregar ${producto.nombre} al pedido`}
                onClick={() => carrito.agregar(paraElCarrito(producto))}
                className="flex size-10 cursor-pointer items-center justify-center rounded-[12px] border-0 bg-acento text-white shadow-[0_3px_10px_rgba(0,0,0,0.22)] transition active:scale-90"
              >
                <Icono nombre="mas" tamano={20} grosor={2.2} />
              </button>
            ) : (
              <SelectorCantidad variante="solido" nombre={producto.nombre} cantidad={cantidad} onCambiar={(n) => carrito.cambiarCantidad(producto.id, n)} onQuitar={() => carrito.quitar(producto.id)} />
            )}
          </div>
        )}
      </div>
      <button type="button" onClick={() => onAbrir(producto)} className="flex cursor-pointer flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-left">
        <h3 className="m-0 line-clamp-2 text-[13.5px] leading-snug font-medium text-tinta">{producto.nombre}</h3>
        <PrecioCompacto producto={producto} />
        <span className="text-[12px] text-apagado">{describirPresentacion(producto.unidadVenta, producto.unidadesPorBulto)}</span>
      </button>
    </li>
  );
}
