import { useSyncExternalStore } from 'react';

/** Debajo de este ancho (el mismo corte `lg` de Tailwind) la aplicación usa la disposición de celular. */
const CONSULTA = '(max-width: 1023px)';

function suscribirse(alCambiar: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const lista = window.matchMedia(CONSULTA);
  lista.addEventListener('change', alCambiar);
  return () => lista.removeEventListener('change', alCambiar);
}

const instantanea = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(CONSULTA).matches;

/** ¿La pantalla es de celular (o tablet chica)? Sin `matchMedia` (pruebas, servidor) se asume computadora. */
export function useEsMovil(): boolean {
  return useSyncExternalStore(suscribirse, instantanea, () => false);
}
