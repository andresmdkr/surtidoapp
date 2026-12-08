import type { ReactNode } from 'react';
import { Icono } from './Icono';

/** Botón principal de una tarjeta sobre el mapa (por ejemplo, «Cómo llegar»). */
export const BOTON_TARJETA_PRINCIPAL =
  'inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-chico bg-oscuro px-2.5 text-[14px] whitespace-nowrap font-semibold text-white no-underline transition duration-150 hover:bg-oscuro-hover hover:text-white active:scale-[0.98]';
/** Botón secundario de una tarjeta sobre el mapa. */
export const BOTON_TARJETA =
  'inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-chico border border-borde-2 bg-superficie px-2.5 text-[14px] whitespace-nowrap font-semibold text-tinta no-underline shadow-suave transition duration-150 hover:bg-suave-2 hover:text-tinta active:scale-[0.98]';

interface Props {
  /** Nombre accesible de la región. */
  etiqueta: string;
  titulo: string;
  subtitulo?: ReactNode;
  onCerrar: () => void;
  children: ReactNode;
}

/**
 * Tarjeta que se apoya sobre la parte de abajo del mapa, como la de un lugar en Google Maps: al tocar un pin se ve
 * ahí mismo (en el celular, el mapa ocupa la pantalla y una tarjeta debajo quedaba fuera de la vista).
 * Va dentro de un contenedor `relative` que envuelve al mapa.
 */
export function TarjetaSobreMapa({ etiqueta, titulo, subtitulo, onCerrar, children }: Props) {
  return (
    <section aria-label={etiqueta} className="anim-entra absolute inset-x-2 bottom-2 z-10 flex flex-col gap-2.5 rounded-tarjeta border border-linea bg-superficie p-3.5 shadow-destacada lg:inset-x-auto lg:left-3 lg:bottom-3 lg:w-[360px]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="m-0 line-clamp-2 text-[16px] leading-snug font-bold break-words">{titulo}</h2>
          {subtitulo && <div className="text-[12.5px] leading-snug text-apagado">{subtitulo}</div>}
        </div>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="-mt-1.5 -mr-1.5 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-apagado hover:bg-suave active:bg-suave">
          <Icono nombre="cerrar" tamano={18} grosor={2.2} />
        </button>
      </div>
      {children}
    </section>
  );
}
