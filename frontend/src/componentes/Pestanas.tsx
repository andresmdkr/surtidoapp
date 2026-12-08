import { useEffect, useRef, useState } from 'react';

/** Una pestaña: su id (lo que guarda la pantalla), el texto que se lee y, si hace falta, un número chico al lado. */
export interface Pestana<T extends string> {
  id: T;
  texto: string;
  /** Cantidad que se muestra al lado del texto (por ejemplo, cuántos pedidos hay en ese estado). Con 0 no se muestra. */
  contador?: number;
  /** Pinta el contador en rojo: ahí hay algo que atender. */
  urgente?: boolean;
}

interface Props<T extends string> {
  /** Nombre del grupo para los lectores de pantalla (por ejemplo, «Estado de los pedidos»). */
  etiqueta: string;
  pestanas: readonly Pestana<T>[];
  /** Id de la pestaña elegida. */
  activa: T;
  onCambiar: (id: T) => void;
}

const ESTILO_BOTON = 'flex h-10 shrink-0 items-center gap-1.5 rounded-[7px] px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors lg:h-8';

/** ¿Queda parte de la fila sin ver hacia la derecha? (En el celular la fila se desliza con el dedo.) */
function hayMasALaDerecha(fila: HTMLElement): boolean {
  return fila.scrollWidth - fila.clientWidth - fila.scrollLeft > 4;
}

/** Marca el contenido de la pantalla por un instante: con esa marca, index.css hace aparecer suavemente la lista o tabla que cambia. */
function animarCambioDeContenido(): void {
  const contenido = document.getElementById('contenido');
  if (!contenido) return;
  contenido.setAttribute('data-cambio', '');
  window.setTimeout(() => contenido.removeAttribute('data-cambio'), 300);
}

/**
 * Fila de pestañas (el control gris con la opción elegida en blanco). Es el mismo en toda la aplicación: Pedidos, Stock,
 * Cobranzas, Facturación, Reportes, Promociones…
 *
 * La pantalla que lo usa guarda cuál está elegida (`activa`) y recibe el aviso cuando la persona toca otra (`onCambiar`).
 * Cada pestaña lleva el id `pestana-<id>`, por si un panel quiere referirse a ella con aria-labelledby.
 */
export function Pestanas<T extends string>({ etiqueta, pestanas, activa, onCambiar }: Props<T>) {
  const fila = useRef<HTMLDivElement>(null);
  const [quedaMas, setQuedaMas] = useState(false);

  // Celular: mientras quede algo por ver a la derecha, ese borde se desvanece (data-mas en index.css).
  // El observador avisa cada vez que cambia el tamaño de la fila (al cargar la pantalla o al girar el teléfono).
  useEffect(() => {
    const elemento = fila.current;
    if (!elemento || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(() => setQuedaMas(hayMasALaDerecha(elemento)));
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  function elegir(id: T, boton: HTMLButtonElement): void {
    // En el celular, la pestaña tocada se centra en la fila.
    boton.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    animarCambioDeContenido();
    onCambiar(id);
  }

  return (
    <div
      ref={fila}
      role="tablist"
      aria-label={etiqueta}
      data-mas={quedaMas ? '' : undefined}
      onScroll={(e) => setQuedaMas(hayMasALaDerecha(e.currentTarget))}
      className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-chico bg-suave p-1"
    >
      {pestanas.map((p) => {
        const elegida = p.id === activa;
        const colorContador = p.urgente ? 'bg-error-fondo text-[#a3262b]' : elegida ? 'bg-suave text-tinta-3' : 'bg-white/70 text-apagado';
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={`pestana-${p.id}`}
            aria-selected={elegida}
            onClick={(e) => elegir(p.id, e.currentTarget)}
            className={`${ESTILO_BOTON} ${elegida ? 'bg-superficie text-tinta shadow-suave' : 'text-tinta-3 hover:text-tinta'}`}
          >
            {p.texto}
            {p.contador !== undefined && p.contador > 0 && <span className={`rounded-full px-1.5 text-[11px] font-semibold ${colorContador}`}>{p.contador}</span>}
          </button>
        );
      })}
    </div>
  );
}
