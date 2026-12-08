import { useEffect } from 'react';
import { configuracionPush, guardarSuscripcionPush, type SuscripcionPushJson } from '../api/notificaciones';

const CLAVE_DESACTIVADO = 'avisos-push-desactivados';

/** La persona tocó «Desactivar en este dispositivo»: no se vuelve a activar sola. */
export function recordarPushDesactivado(desactivado: boolean): void {
  try {
    if (desactivado) localStorage.setItem(CLAVE_DESACTIVADO, '1');
    else localStorage.removeItem(CLAVE_DESACTIVADO);
  } catch {
    /* sin almacenamiento: no se recuerda */
  }
}

const estaDesactivado = (): boolean => {
  try {
    return localStorage.getItem(CLAVE_DESACTIVADO) === '1';
  } catch {
    return false;
  }
};

export const pushSoportado = (): boolean => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

/** La clave pública VAPID viene en base64 «url safe»; el navegador la quiere como bytes. */
export function claveABytes(base64: string): Uint8Array {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4);
  const crudo = atob((base64 + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(crudo, (c) => c.charCodeAt(0));
}

/**
 * La suscripción de este dispositivo, atada a la clave pública VAPID actual del servidor. Una suscripción hecha con OTRA clave
 * (por ejemplo, antes de corregir las claves del servidor) nunca podría recibir avisos: se da de baja y se crea de nuevo.
 */
export async function suscripcionConLaClaveActual(registro: ServiceWorkerRegistration, clavePublica: string): Promise<PushSubscription> {
  const clave = claveABytes(clavePublica);
  const existente = await registro.pushManager.getSubscription();
  if (existente) {
    const actual = existente.options?.applicationServerKey;
    const igual = !actual || (actual.byteLength === clave.length && new Uint8Array(actual).every((b, i) => b === clave[i]));
    if (igual) return existente;
    await existente.unsubscribe();
  }
  return registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave as BufferSource });
}

/**
 * Cada vez que se abre la app con la sesión iniciada, deja el dispositivo bien registrado para los avisos push: si ya
 * había dado permiso, vuelve a avisarle al servidor cuál es la suscripción de este dispositivo (a nombre de quien tiene la
 * sesión abierta ahora) y, si la suscripción se perdió (el navegador la renueva o se limpiaron los datos), la crea de nuevo.
 * Así los avisos no dejan de llegar por un cambio de cuenta o una suscripción vencida. No pide permisos ni activa nada que la
 * persona no haya activado antes.
 */
export function useSincronizarPush(sesionIniciada: boolean): void {
  useEffect(() => {
    if (!sesionIniciada || !pushSoportado() || Notification.permission !== 'granted' || estaDesactivado()) return;
    let cancelado = false;
    void (async () => {
      try {
        const configuracion = await configuracionPush();
        if (cancelado || !configuracion.disponible || !configuracion.clavePublica) return;
        const registro = await navigator.serviceWorker.ready;
        const suscripcion = await suscripcionConLaClaveActual(registro, configuracion.clavePublica);
        if (!cancelado) await guardarSuscripcionPush(suscripcion.toJSON() as SuscripcionPushJson);
      } catch {
        /* sin conexión o sin permiso: se reintenta la próxima vez que se abra la app */
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [sesionIniciada]);
}
