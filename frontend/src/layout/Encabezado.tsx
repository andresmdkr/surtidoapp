import type { ReactNode } from 'react';
import { Campana } from '../notificaciones/Campana';
import { useEsMovil } from '../utilidades/useEsMovil';
import { BuscadorGlobal } from './BuscadorGlobal';

/**
 * Cabecera de cada pantalla: título grande en serif, una línea de resumen y, a la derecha, el buscador
 * global y la campana de notificaciones.
 */
export function Encabezado({ titulo, subtitulo }: { titulo: string; subtitulo?: ReactNode }) {
  // En el celular la búsqueda y los avisos viven en la barra superior fija, no en cada pantalla.
  const esMovil = useEsMovil();
  return (
    <header className="flex items-start justify-between gap-3 md:gap-6">
      <div className="flex min-w-0 flex-col gap-1.5">
        {/* Un nombre largo (un comercio con razón social extensa) baja de tamaño y se corta en tres renglones, así no se come la pantalla. */}
        <h1 title={titulo} className={`m-0 font-serif leading-tight font-medium tracking-[-0.01em] break-words ${titulo.length > 34 ? 'line-clamp-3 text-[20px] md:text-[26px]' : 'text-[24px] md:text-[30px]'}`}>
          {titulo}
        </h1>
        {subtitulo && <p className="m-0 text-[13px] leading-snug text-tinta-3 md:text-[13.5px]">{subtitulo}</p>}
      </div>

      {!esMovil && (
        <div className="flex items-center gap-2.5">
          <BuscadorGlobal />
          <Campana />
        </div>
      )}
    </header>
  );
}
