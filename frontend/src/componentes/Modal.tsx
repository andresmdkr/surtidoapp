import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icono } from './Icono';

interface Props {
  titulo: string;
  /** Línea chica sobre el título (por ejemplo, "Producto"). */
  etiqueta?: string;
  onCerrar: () => void;
  children: ReactNode;
  /** Ancho máximo del panel en píxeles. */
  ancho?: number;
}

const FOCALIZABLES = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Ventana de diálogo accesible: se cierra con Escape o tocando afuera, atrapa el foco mientras está abierta,
 * lo devuelve a donde estaba al cerrarse y bloquea el desplazamiento de la página de fondo.
 */
export function Modal({ titulo, etiqueta, onCerrar, children, ancho = 520 }: Props) {
  const idTitulo = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Siempre se llama a la versión más reciente de onCerrar sin volver a armar los listeners del teclado.
  const alCerrar = useRef(onCerrar);
  useEffect(() => {
    alCerrar.current = onCerrar;
  });

  // Cierre animado: la hoja baja antes de desmontarse. Sin animaciones (o sin matchMedia) se cierra de inmediato.
  const [saliendo, setSaliendo] = useState(false);
  const temporizador = useRef<number | undefined>(undefined);
  const cerrar = (): void => {
    if (temporizador.current !== undefined) return;
    const animar = typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animar) {
      alCerrar.current();
      return;
    }
    setSaliendo(true);
    temporizador.current = window.setTimeout(() => alCerrar.current(), 220);
  };
  useEffect(() => () => window.clearTimeout(temporizador.current), []);
  const cerrarActual = useRef(cerrar);
  useEffect(() => {
    cerrarActual.current = cerrar;
  });

  // Arrastrar la hoja hacia abajo desde cualquier punto (celular) para cerrarla: solo cuando está arriba del todo
  // y el gesto es vertical, así no molesta al desplazar el contenido ni las filas que se deslizan de costado.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    let inicio: { x: number; y: number; t: number } | null = null;
    let dy = 0;
    let arrastrando = false;
    const alEmpezar = (e: TouchEvent): void => {
      const toque = e.touches[0];
      inicio = toque && e.touches.length === 1 && el.scrollTop <= 0 ? { x: toque.clientX, y: toque.clientY, t: e.timeStamp } : null;
      dy = 0;
      arrastrando = false;
    };
    const alMover = (e: TouchEvent): void => {
      const toque = e.touches[0];
      if (!inicio || !toque) return;
      const mx = toque.clientX - inicio.x;
      const my = toque.clientY - inicio.y;
      if (!arrastrando) {
        if (Math.abs(mx) > Math.abs(my) || my < -4 || el.scrollTop > 0) {
          if (Math.abs(mx) > 6 || my < -4) inicio = null;
          return;
        }
        if (my < 10) return;
        arrastrando = true;
        el.style.transition = 'none';
      }
      e.preventDefault();
      dy = Math.max(0, my);
      el.style.transform = `translateY(${dy}px)`;
      el.style.setProperty('--arrastre', `${dy}px`);
    };
    const alSoltar = (e: TouchEvent): void => {
      if (!arrastrando || !inicio) {
        inicio = null;
        return;
      }
      const rapido = dy / Math.max(1, e.timeStamp - inicio.t) > 0.5;
      inicio = null;
      arrastrando = false;
      if (dy > 110 || (rapido && dy > 30)) {
        cerrarActual.current();
      } else {
        el.style.transition = 'transform 0.2s ease-out';
        el.style.transform = '';
      }
    };
    el.addEventListener('touchstart', alEmpezar, { passive: true });
    el.addEventListener('touchmove', alMover, { passive: false });
    el.addEventListener('touchend', alSoltar);
    el.addEventListener('touchcancel', alSoltar);
    return () => {
      el.removeEventListener('touchstart', alEmpezar);
      el.removeEventListener('touchmove', alMover);
      el.removeEventListener('touchend', alSoltar);
      el.removeEventListener('touchcancel', alSoltar);
    };
  }, []);

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const el = panel.current;
    const primero = el?.querySelector<HTMLElement>('[data-foco-inicial], input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
    (primero ?? el?.querySelector<HTMLElement>(FOCALIZABLES) ?? el)?.focus();

    const alTecla = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cerrarActual.current();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const elementos = [...el.querySelectorAll<HTMLElement>(FOCALIZABLES)];
      if (elementos.length === 0) return;
      const inicio = elementos[0]!;
      const fin = elementos[elementos.length - 1]!;
      if (e.shiftKey && document.activeElement === inicio) {
        e.preventDefault();
        fin.focus();
      } else if (!e.shiftKey && document.activeElement === fin) {
        e.preventDefault();
        inicio.focus();
      }
    };
    document.addEventListener('keydown', alTecla);
    return () => {
      document.removeEventListener('keydown', alTecla);
      document.body.style.overflow = overflowAnterior;
      anterior?.focus?.();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label="Cerrar ventana" onClick={cerrar} data-saliendo={saliendo || undefined} className="modal-fondo absolute inset-0 cursor-default bg-[rgba(40,46,58,0.38)]" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        style={{ maxWidth: ancho }}
        data-saliendo={saliendo || undefined}
        className="modal-hoja relative flex max-h-[92dvh] w-full flex-col gap-4 overflow-y-auto rounded-t-[22px] bg-superficie p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-modal outline-none sm:rounded-tarjeta sm:p-[22px]"
      >
        <div aria-hidden="true" className="-mx-5 -mb-2 -mt-5 flex h-8 shrink-0 items-center justify-center sm:hidden">
          <span className="h-1 w-10 rounded-full bg-borde-2" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            {etiqueta && <span className="self-start rounded-[6px] bg-acento-fondo px-2 py-0.5 text-[11px] font-semibold text-acento-tinta">{etiqueta}</span>}
            <h2 id={idTitulo} className="m-0 font-serif text-[22px] leading-tight font-medium">
              {titulo}
            </h2>
          </div>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="flex size-8 shrink-0 items-center justify-center rounded-chico text-tinta-2 hover:bg-suave">
            <Icono nombre="cerrar" tamano={16} grosor={2} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
