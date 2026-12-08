import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icono } from './Icono';

interface Props {
  etiqueta?: string;
  /** Clases de la lista: márgenes, espacios y ajuste al borde (el resto lo pone el componente). */
  className?: string;
  children: ReactNode;
}

/**
 * Lista horizontal que se desliza con el dedo, sin barra de desplazamiento a la vista (rompe la estética).
 * En computadora, mientras queda algo por ver, aparecen flechas en los bordes para recorrerla con el mouse.
 */
export function Deslizable({ etiqueta, className = '', children }: Props) {
  const lista = useRef<HTMLUListElement>(null);
  const [mas, setMas] = useState({ antes: false, despues: false });

  useEffect(() => {
    const el = lista.current;
    if (!el) return;
    const medir = (): void => {
      const antes = el.scrollLeft > 4;
      const despues = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setMas((previo) => (previo.antes === antes && previo.despues === despues ? previo : { antes, despues }));
    };
    el.addEventListener('scroll', medir, { passive: true });
    const cambios = new MutationObserver(medir); // llegan o se van tarjetas
    cambios.observe(el, { childList: true });
    const tamano = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir); // cambia el ancho de la pantalla o de las imágenes
    tamano?.observe(el);
    for (const hijo of Array.from(el.children)) tamano?.observe(hijo);
    return () => {
      el.removeEventListener('scroll', medir);
      cambios.disconnect();
      tamano?.disconnect();
    };
  }, []);

  const mover = (sentido: 1 | -1): void => {
    const el = lista.current;
    if (el) el.scrollBy({ left: sentido * Math.max(220, el.clientWidth * 0.8), behavior: 'smooth' });
  };
  const flecha = 'absolute top-1/2 z-10 hidden size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-linea bg-superficie text-tinta shadow-suave transition hover:bg-suave-2 active:scale-90 lg:flex';
  return (
    <div className="relative">
      <ul ref={lista} {...(etiqueta ? { 'aria-label': etiqueta } : {})} className={`m-0 flex list-none snap-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
        {children}
      </ul>
      {mas.antes && (
        <button type="button" aria-label={etiqueta ? `${etiqueta}: ver los anteriores` : 'Ver los anteriores'} onClick={() => mover(-1)} className={`${flecha} -left-3`}>
          <Icono nombre="atras" tamano={16} grosor={2.2} />
        </button>
      )}
      {mas.despues && (
        <button type="button" aria-label={etiqueta ? `${etiqueta}: ver más` : 'Ver más'} onClick={() => mover(1)} className={`${flecha} -right-3`}>
          <Icono nombre="derecha" tamano={16} grosor={2.2} />
        </button>
      )}
    </div>
  );
}
