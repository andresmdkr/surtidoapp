import type { ReactNode } from 'react';
import { Icono, type NombreIcono } from './Icono';

/** Mensaje para cuando no hay datos (o no hubo resultados) y para los errores de carga. */
export function EstadoVacio({ icono = 'info', titulo, children, accion }: { icono?: NombreIcono; titulo: string; children?: ReactNode; accion?: ReactNode }) {
  return (
    <div className="anim-entra flex flex-col items-center gap-2.5 px-4 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-[10px] bg-suave text-tinta-3">
        <Icono nombre={icono} tamano={20} />
      </span>
      <p className="m-0 text-[14px] font-semibold">{titulo}</p>
      {children && <p className="m-0 max-w-sm text-[13px] text-tinta-3">{children}</p>}
      {accion}
    </div>
  );
}

/** Filas "fantasma" que se muestran mientras carga una tabla. */
export function CargandoFilas({ filas = 6 }: { filas?: number }) {
  return (
    <div role="status" aria-label="Cargando" className="flex flex-col">
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3 border-b border-linea-2 py-3">
          <span className="size-10 shrink-0 rounded-full bg-suave" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3.5 w-2/5 rounded bg-suave" />
            <span className="h-3 w-3/5 rounded bg-suave-2" />
          </span>
          <span className="h-4 w-14 rounded bg-suave" />
        </div>
      ))}
    </div>
  );
}
