import { useSyncExternalStore } from 'react';

/** Evento que el navegador ofrece cuando la aplicación se puede instalar (Chrome, Edge, Android). */
interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let evento: EventoInstalacion | null = null;
let instalada = false;
const oyentes = new Set<() => void>();
const avisar = (): void => oyentes.forEach((o) => o());

/** Se llama una vez al arrancar: el navegador dispara el evento muy temprano y hay que guardarlo para usarlo después. */
export function escucharInstalacion(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    evento = e as EventoInstalacion;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    evento = null;
    instalada = true;
    avisar();
  });
}

/** ¿La aplicación ya corre instalada (ventana propia)? */
export const estaInstalada = (): boolean => instalada || window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as { standalone?: boolean }).standalone === true;

export const esIos = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent);

const suscribir = (o: () => void): (() => void) => {
  oyentes.add(o);
  return () => oyentes.delete(o);
};

/** Ofrece instalar la aplicación si el navegador lo permite. */
export function useInstalacion(): { puedeInstalar: boolean; instalar: () => Promise<void> } {
  const disponible = useSyncExternalStore(suscribir, () => evento !== null);
  return {
    puedeInstalar: disponible,
    instalar: async () => {
      if (!evento) return;
      await evento.prompt();
      await evento.userChoice;
      evento = null;
      avisar();
    },
  };
}
