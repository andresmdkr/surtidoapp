import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as EventoPuntero } from 'react';

interface Opciones {
  /** Solo se anima y se puede arrastrar mientras está activo (por ejemplo, cuando se está cambiando el orden). */
  activo: boolean;
  /** Ids de las filas que se pueden ordenar, en el orden en que se ven. */
  ids: number[];
  /** Se llama con el orden nuevo cuando se suelta una fila arrastrada en otro lugar. */
  alOrdenar: (ids: number[]) => void;
}

interface Arrastre {
  id: number;
  origen: number;
  destino: number;
  dy: number;
  altura: number;
}

const ESPERA_MS = 450;
const TOLERANCIA_PX = 10;

const vibrar = (ms: number): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* sin vibración */
  }
};

/**
 * Ordenar filas de una lista con animación y arrastrando:
 *  · cuando el orden cambia (por ejemplo, con las flechas), cada fila se desliza desde donde estaba hasta su lugar nuevo y
 *    la que se movió se resalta un instante;
 *  · manteniendo apretada una fila unos instantes el teléfono vibra y se la puede llevar hasta el lugar que se quiere: las
 *    demás se corren para dejarle sitio y, al soltarla, queda ahí (la que estaba en ese lugar baja).
 */
export function useOrdenArrastrable({ activo, ids, alOrdenar }: Opciones) {
  const elementos = useRef(new Map<number, HTMLElement>());
  const previo = useRef<{ orden: string; posiciones: Map<number, number> }>({ orden: '', posiciones: new Map() });
  const destacar = useRef<number | null>(null);
  const omitirAnimacion = useRef(false);
  const ignorarClick = useRef(false);
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const gesto = useRef<{ id: number; x: number; y: number; scrollInicial: number; ultimoY: number; temporizador: number | undefined; activado: boolean; rects: Map<number, { centro: number; altura: number; top: number }>; arrastre: Arrastre | null; cuadro: number | undefined } | null>(null);
  const idsRef = useRef(ids);
  const alOrdenarRef = useRef(alOrdenar);
  useEffect(() => {
    idsRef.current = ids;
    alOrdenarRef.current = alOrdenar;
  });

  const registrar = useCallback(
    (id: number) => (el: HTMLElement | null) => {
      if (el) elementos.current.set(id, el);
      else elementos.current.delete(id);
    },
    [],
  );

  /** Avisa que esta fila es la que la persona movió (para resaltarla cuando se acomode). */
  const marcarMovida = useCallback((id: number) => {
    destacar.current = id;
  }, []);

  // --- Animación de deslizamiento cuando cambia el orden ---
  const orden = ids.join(',');
  useLayoutEffect(() => {
    const posiciones = new Map<number, number>();
    for (const id of ids) {
      const el = elementos.current.get(id);
      if (el) posiciones.set(id, el.getBoundingClientRect().top + window.scrollY);
    }
    if (activo && previo.current.orden !== '' && previo.current.orden !== orden && !omitirAnimacion.current) {
      for (const [id, ahora] of posiciones) {
        const antes = previo.current.posiciones.get(id);
        const el = elementos.current.get(id);
        if (antes === undefined || !el || typeof el.animate !== 'function') continue;
        const dy = antes - ahora;
        if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        if (id === destacar.current) {
          el.animate(
            [
              { boxShadow: '0 0 0 3px rgba(31, 91, 234, 0.45)', backgroundColor: 'rgba(232, 238, 255, 0.95)' },
              { boxShadow: '0 0 0 0 rgba(31, 91, 234, 0)', backgroundColor: 'rgba(232, 238, 255, 0)' },
            ],
            { duration: 900, easing: 'ease-out' },
          );
        }
      }
    }
    destacar.current = null;
    omitirAnimacion.current = false;
    previo.current = { orden, posiciones };
  });

  // --- Arrastrar manteniendo apretado ---
  // Las funciones se crean una sola vez (solo usan referencias estables), así los eventos de la ventana se pueden quitar siempre.
  const gestor = useMemo(() => {
    function evitarDesplazamiento(e: TouchEvent): void {
      if (gesto.current?.activado && e.cancelable) e.preventDefault();
    }

    function limpiar(): void {
      const g = gesto.current;
      if (!g) return;
      window.clearTimeout(g.temporizador);
      if (g.cuadro !== undefined) cancelAnimationFrame(g.cuadro);
      window.removeEventListener('pointermove', alMover);
      window.removeEventListener('pointerup', alSoltar);
      window.removeEventListener('pointercancel', alSoltar);
      window.removeEventListener('touchmove', evitarDesplazamiento);
      gesto.current = null;
      setArrastre(null);
    }

    function calcular(): void {
      const g = gesto.current;
      if (!g?.activado) return;
      const propia = g.rects.get(g.id)!;
      const dy = g.ultimoY - g.y + (window.scrollY - g.scrollInicial);
      const centro = propia.centro + dy;
      const lista = idsRef.current;
      let destino = 0;
      for (const id of lista) {
        if (id !== g.id && g.rects.get(id)!.centro < centro) destino++;
      }
      const nuevo: Arrastre = { id: g.id, origen: lista.indexOf(g.id), destino, dy, altura: propia.altura };
      g.arrastre = nuevo;
      setArrastre(nuevo);
    }

    function autodesplazar(): void {
      const g = gesto.current;
      if (!g?.activado) return;
      if (g.ultimoY < 90) {
        window.scrollBy(0, -14);
        calcular();
      } else if (g.ultimoY > window.innerHeight - 170) {
        window.scrollBy(0, 14);
        calcular();
      }
      g.cuadro = requestAnimationFrame(autodesplazar);
    }

    function activar(): void {
      const g = gesto.current;
      if (!g) return;
      const rects = new Map<number, { centro: number; altura: number; top: number }>();
      for (const id of idsRef.current) {
        const el = elementos.current.get(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rects.set(id, { top: r.top + window.scrollY, altura: r.height, centro: r.top + window.scrollY + r.height / 2 });
      }
      if (!rects.has(g.id)) {
        limpiar();
        return;
      }
      g.rects = rects;
      g.activado = true;
      g.scrollInicial = window.scrollY;
      g.ultimoY = g.y;
      vibrar(40);
      window.addEventListener('touchmove', evitarDesplazamiento, { passive: false });
      calcular();
      g.cuadro = requestAnimationFrame(autodesplazar);
    }

    function alMover(e: PointerEvent): void {
      const g = gesto.current;
      if (!g) return;
      if (!g.activado) {
        // Si la persona se mueve antes de tiempo, solo quería desplazarse por la pantalla.
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > TOLERANCIA_PX) limpiar();
        return;
      }
      g.ultimoY = e.clientY;
      calcular();
    }

    function alSoltar(): void {
      const g = gesto.current;
      if (!g) return;
      if (g.activado && g.arrastre) {
        const { id, origen, destino } = g.arrastre;
        ignorarClick.current = true;
        window.setTimeout(() => {
          ignorarClick.current = false;
        }, 400);
        if (destino !== origen) {
          const nuevo = idsRef.current.filter((x) => x !== id);
          nuevo.splice(destino, 0, id);
          destacar.current = id;
          omitirAnimacion.current = true;
          vibrar(20);
          alOrdenarRef.current(nuevo);
        }
      }
      limpiar();
      setArrastre(null);
    }

    function empezar(id: number, x: number, y: number): void {
      gesto.current = { id, x, y, scrollInicial: window.scrollY, ultimoY: y, temporizador: window.setTimeout(activar, ESPERA_MS), activado: false, rects: new Map(), arrastre: null, cuadro: undefined };
      window.addEventListener('pointermove', alMover);
      window.addEventListener('pointerup', alSoltar);
      window.addEventListener('pointercancel', alSoltar);
    }

    return { limpiar, empezar };
  }, []);

  useEffect(() => gestor.limpiar, [gestor]);
  useEffect(() => {
    if (!activo) gestor.limpiar();
  }, [activo, gestor]);

  /** Eventos para la fila: mantener apretada empieza el arrastre. */
  const propsDe = (id: number) => ({
    onPointerDown: (e: EventoPuntero<HTMLElement>): void => {
      if (!activo || !idsRef.current.includes(id) || gesto.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button, input, label, select, textarea')) return;
      gestor.empezar(id, e.clientX, e.clientY);
    },
    onContextMenu: (e: { preventDefault: () => void }): void => {
      if (activo) e.preventDefault();
    },
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }): void => {
      if (ignorarClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  });

  /** Estilo de la fila mientras se arrastra: la que se lleva sigue al dedo y las demás se corren para dejarle sitio. */
  const estiloDe = (id: number): CSSProperties | undefined => {
    if (!arrastre) return undefined;
    const lista = ids;
    const indice = lista.indexOf(id);
    if (indice < 0) return undefined;
    if (id === arrastre.id) {
      return { transform: `translateY(${arrastre.dy}px) scale(1.02)`, zIndex: 30, position: 'relative', boxShadow: '0 12px 28px rgba(17, 19, 24, 0.22)', backgroundColor: 'var(--color-superficie)', borderRadius: '16px', transition: 'box-shadow 120ms, transform 0s', touchAction: 'none' };
    }
    let corrimiento = 0;
    if (arrastre.destino > arrastre.origen && indice > arrastre.origen && indice <= arrastre.destino) corrimiento = -arrastre.altura;
    else if (arrastre.destino < arrastre.origen && indice >= arrastre.destino && indice < arrastre.origen) corrimiento = arrastre.altura;
    return { transform: `translateY(${corrimiento}px)`, transition: 'transform 180ms ease' };
  };

  return { registrar, propsDe, estiloDe, marcarMovida, arrastrando: arrastre?.id ?? null };
}
