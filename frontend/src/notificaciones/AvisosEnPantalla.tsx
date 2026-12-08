import { useEffect } from 'react';
import { Link } from 'react-router';
import type { Notificacion } from '../api/notificaciones';

/** Aviso que aparece unos segundos en una esquina cuando llega una notificación en tiempo real. */
export function AvisosEnPantalla({ avisos, onDescartar }: { avisos: Notificacion[]; onDescartar: (id: number) => void }) {
  useEffect(() => {
    const temporizadores = avisos.map((a) => setTimeout(() => onDescartar(a.id), 7000));
    return () => temporizadores.forEach(clearTimeout);
  }, [avisos, onDescartar]);

  if (avisos.length === 0) return null;
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-50 lg:bottom-4 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2.5">
      {avisos.map((a) => (
        <div key={a.id} className="pointer-events-auto flex items-start gap-3 rounded-[12px] border border-borde-2 bg-superficie p-3.5 shadow-destacada">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-acento" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[13px] font-semibold">{a.titulo}</span>
            {a.mensaje && <span className="text-[12px] text-tinta-3">{a.mensaje}</span>}
            {a.link && (
              <Link to={a.link} onClick={() => onDescartar(a.id)} className="mt-1 text-[12px] font-semibold">
                Ver →
              </Link>
            )}
          </div>
          <button type="button" aria-label="Cerrar aviso" onClick={() => onDescartar(a.id)} className="text-[16px] leading-none text-apagado hover:text-tinta">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
