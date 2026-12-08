import { createECDH } from 'node:crypto';
import webpush from 'web-push';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SuscripcionPush {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface MensajePush {
  titulo: string;
  mensaje: string | null;
  link: string | null;
  /** Agrupa avisos del mismo tipo para que el navegador no apile uno por cada evento. */
  tag: string;
  /** Cómo se ve: elige el ícono, la vibración y el botón de la notificación (ver `frontend/public/sw.js`). */
  estilo: string;
}

/** Describe por qué falló un envío (para el aviso de prueba y el registro del servidor). */
export function describirErrorPush(error: unknown): string {
  const e = error as { message?: string; statusCode?: number; body?: string };
  const codigo = e.statusCode ? ` (respuesta ${e.statusCode} del servicio de avisos del navegador)` : '';
  const cuerpo = e.body ? `: ${String(e.body).slice(0, 200)}` : '';
  return `${e.message ?? 'Error desconocido'}${codigo}${cuerpo}`;
}

/** Resultado de un envío: `expirada` = el navegador ya no acepta esa suscripción y hay que borrarla. */
export type ResultadoPush = 'ok' | 'expirada';

/** Notificaciones push (Web Push con claves VAPID). */
export interface ServicioPush {
  /** false si faltan las claves VAPID: la app funciona igual, solo sin push. */
  disponible: boolean;
  clavePublica: string | null;
  /** Si no está disponible por un problema de configuración, qué pasa (para mostrarlo y arreglarlo). */
  motivoNoDisponible?: string;
  enviar(suscripcion: SuscripcionPush, mensaje: MensajePush): Promise<ResultadoPush>;
}

export const pushNulo: ServicioPush = {
  disponible: false,
  clavePublica: null,
  async enviar() {
    return 'ok';
  },
};

const aBytes = (base64Url: string): Buffer => Buffer.from(base64Url.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/**
 * Comprueba que las claves VAPID sean válidas y sean un par: la pública, un punto de 65 bytes de la curva P-256; la privada, de 32
 * bytes, y que genere esa misma pública. Devuelve el problema (en castellano) o null si están bien. Sirve para detectar una clave
 * cortada o mal pegada al cargar las variables en el hosting, que de otro modo solo se nota cuando el navegador rechaza los avisos.
 */
export function validarClavesVapid(clavePublica: string, clavePrivada: string): string | null {
  const publica = aBytes(clavePublica);
  const privada = aBytes(clavePrivada);
  if (publica.length !== 65 || publica[0] !== 4) return `La clave pública (VAPID_PUBLIC_KEY) no es válida: tiene ${clavePublica.length} caracteres y tendría que tener 87. Copiala de nuevo completa, sin espacios ni comillas.`;
  if (privada.length !== 32) return `La clave privada (VAPID_PRIVATE_KEY) no es válida: tiene ${clavePrivada.length} caracteres y tendría que tener 43. Copiala de nuevo completa, sin espacios ni comillas.`;
  try {
    const curva = createECDH('prime256v1');
    curva.setPrivateKey(privada);
    if (!curva.getPublicKey().equals(publica)) return 'La clave pública y la privada no son un par: se generaron por separado o una está mal copiada. Cargá las dos del mismo par (npm run vapid).';
  } catch {
    return 'Las claves VAPID no son válidas: la privada no es una clave de la curva P-256. Generá un par nuevo con «npm run vapid» y cargá las dos.';
  }
  return null;
}

export function crearServicioPush(config: { clavePublica: string; clavePrivada: string; contacto: string }): ServicioPush {
  // urgency «high»: en Android, con el celular quieto o en ahorro de batería (Doze), los avisos de prioridad normal se demoran
  // hasta que se abre el teléfono o la app; con prioridad alta llegan al momento.
  const opciones = { vapidDetails: { subject: config.contacto, publicKey: config.clavePublica, privateKey: config.clavePrivada }, TTL: 60 * 60 * 24, urgency: 'high' as const };
  return {
    disponible: true,
    clavePublica: config.clavePublica,
    async enviar(suscripcion, mensaje) {
      try {
        await webpush.sendNotification({ endpoint: suscripcion.endpoint, keys: { p256dh: suscripcion.p256dh, auth: suscripcion.auth } }, JSON.stringify(mensaje), opciones);
        return 'ok';
      } catch (error) {
        const estado = (error as { statusCode?: number }).statusCode;
        // 404 y 410: la persona desinstaló la app o revocó el permiso.
        if (estado === 404 || estado === 410) return 'expirada';
        throw error;
      }
    },
  };
}

/** Push real si hay claves VAPID configuradas y son válidas; si no, un servicio nulo (con el motivo, si es porque están mal). */
export function crearPushDesdeEntorno(): ServicioPush {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return pushNulo;
  const problema = validarClavesVapid(env.VAPID_PUBLIC_KEY.trim(), env.VAPID_PRIVATE_KEY.trim());
  if (problema) {
    logger.error(`Los avisos push quedaron desactivados: ${problema}`);
    return { ...pushNulo, motivoNoDisponible: problema };
  }
  // (se recortan espacios y saltos de línea: es un error común al pegar las claves en el hosting y las vuelve inválidas)
  return crearServicioPush({ clavePublica: env.VAPID_PUBLIC_KEY.trim(), clavePrivada: env.VAPID_PRIVATE_KEY.trim(), contacto: env.VAPID_SUBJECT.trim() });
}
