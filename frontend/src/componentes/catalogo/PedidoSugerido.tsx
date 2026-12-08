import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { obtenerPedidoSugerido } from '../../api/catalogo';
import { useCarrito } from '../../carrito/ContextoCarrito';
import { formatearMoneda } from '../../utilidades/formato';
import { Boton } from '../Boton';
import { Icono } from '../Icono';
import { Miniatura, SelectorCantidad } from '../PedidosUi';
import { paraElCarrito } from './TarjetaDeProducto';

interface Props {
  /** Cuántos se muestran de entrada (el resto, con «Ver todos»). */
  limite?: number;
  /** En el inicio: lleva al catálogo para ver y agregar todo el pedido sugerido. */
  enlaceAlCatalogo?: boolean;
}

/**
 * «Tu pedido de siempre»: los productos que el comercio suele pedir y ya le toca volver a pedir, con la cantidad habitual y
 * el motivo. Se agregan de a uno o todos juntos; el comercio siempre revisa el pedido antes de enviarlo. Si todavía no hay
 * historia suficiente (o no hay nada para sugerir), no se muestra.
 */
export function PedidoSugerido({ limite = 5, enlaceAlCatalogo = false }: Props) {
  const carrito = useCarrito();
  const [verTodos, setVerTodos] = useState(false);
  const sugerido = useQuery({ queryKey: ['sugerencias', 'pedido'], queryFn: obtenerPedidoSugerido, staleTime: 60_000 });
  const todas = sugerido.data?.sugerencias ?? [];
  if (todas.length === 0) return null;

  const visibles = verTodos ? todas : todas.slice(0, limite);
  const faltantes = todas.filter((s) => carrito.cantidadDe(s.producto.id) === 0);
  const total = faltantes.reduce((suma, s) => suma + Number(s.producto.precio) * s.cantidad, 0);

  return (
    <section aria-label="Tu pedido de siempre" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 p-4 lg:border lg:border-linea lg:bg-transparent lg:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 flex items-center gap-2 text-[17px] font-bold tracking-[-0.01em]">
            <span className="flex size-6 items-center justify-center rounded-[8px] bg-acento-fondo text-acento">
              <Icono nombre="pedidos" tamano={14} grosor={2.2} />
            </span>
            Tu pedido de siempre
          </h2>
          <p className="m-0 text-[12.5px] text-apagado">Armado con lo que solés pedir y ya te toca.</p>
        </div>
        {faltantes.length > 0 ? (
          <Boton
            className="h-10 px-4"
            aria-label={`Agregar los ${faltantes.length} productos sugeridos al pedido`}
            onClick={() => {
              for (const s of faltantes) carrito.agregar(paraElCarrito(s.producto), s.cantidad);
            }}
          >
            Agregar todo ({faltantes.length}) · {formatearMoneda(total)}
          </Boton>
        ) : (
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-exito">
            <Icono nombre="check" tamano={15} grosor={2.4} />
            Ya está todo en tu pedido
          </span>
        )}
      </div>

      <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
        {visibles.map((s) => {
          const cantidad = carrito.cantidadDe(s.producto.id);
          return (
            <li key={s.producto.id} className="flex items-center gap-3 py-2.5">
              <Miniatura url={s.producto.imagenUrl} nombre={s.producto.nombre} tamano={48} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="line-clamp-2 text-[13.5px] leading-snug font-semibold [overflow-wrap:anywhere]">{s.producto.nombre}</span>
                <span className="text-[12px] text-apagado">{s.motivo}</span>
                <span className="text-[12.5px] font-semibold">{formatearMoneda(s.producto.precio)}</span>
              </div>
              {cantidad === 0 ? (
                <button
                  type="button"
                  aria-label={`Sumar ${s.cantidad} de ${s.producto.nombre} (lo de siempre)`}
                  onClick={() => carrito.agregar(paraElCarrito(s.producto), s.cantidad)}
                  className="flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-[12px] border-0 bg-acento px-3 text-[13px] font-bold text-white transition active:scale-95"
                >
                  <Icono nombre="mas" tamano={16} grosor={2.4} />
                  {s.cantidad}
                </button>
              ) : (
                <SelectorCantidad variante="suave" nombre={s.producto.nombre} cantidad={cantidad} onCambiar={(n) => carrito.cambiarCantidad(s.producto.id, n)} onQuitar={() => carrito.quitar(s.producto.id)} />
              )}
            </li>
          );
        })}
      </ul>

      {enlaceAlCatalogo ? (
        <Link to="/catalogo" className="text-[13px] font-semibold">
          Ver y ajustar en el catálogo →
        </Link>
      ) : (
        todas.length > limite && (
          <button type="button" onClick={() => setVerTodos((v) => !v)} className="w-fit cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-acento hover:underline">
            {verTodos ? 'Ver menos' : `Ver los ${todas.length}`}
          </button>
        )
      )}
    </section>
  );
}
