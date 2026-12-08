import { useEffect } from 'react';

/**
 * Mantiene la pantalla encendida mientras `activo` (por ejemplo, durante un recorrido de reparto) para que no se apague
 * entre parada y parada. Si el navegador no lo permite, no hace nada. Se vuelve a pedir al volver a la app.
 */
export function useMantenerPantallaEncendida(activo: boolean): void {
  useEffect(() => {
    if (!activo || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinela: WakeLockSentinel | null = null;
    let cancelado = false;
    const pedir = async (): Promise<void> => {
      try {
        sentinela = await navigator.wakeLock.request('screen');
        if (cancelado) await sentinela.release();
      } catch {
        /* sin permiso o sin soporte: la pantalla se apaga como siempre */
      }
    };
    const alVolver = (): void => {
      if (document.visibilityState === 'visible' && !cancelado) void pedir();
    };
    void pedir();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', alVolver);
      void sentinela?.release().catch(() => undefined);
    };
  }, [activo]);
}
