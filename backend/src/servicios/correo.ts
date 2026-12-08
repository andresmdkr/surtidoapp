import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface DestinoCorreo {
  email: string;
  nombre: string;
}

/** Contenido de un aviso por email (pedido confirmado, factura emitida, deuda vencida…). */
export interface AvisoCorreo {
  asunto: string;
  titulo: string;
  mensaje: string | null;
  /** Enlace absoluto a la pantalla relacionada. */
  enlace: string | null;
}

/** Envío de emails. */
export interface ServicioCorreo {
  enviarRestablecimientoDePassword(destino: DestinoCorreo, enlace: string): Promise<void>;
  enviarAviso(destino: DestinoCorreo, aviso: AvisoCorreo): Promise<void>;
}

const escapar = (texto: string): string =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Cuerpo del email: HTML sencillo (con todo el texto escapado) y su versión en texto plano. */
export function armarAviso(destino: DestinoCorreo, aviso: AvisoCorreo, producto = 'SurtidoAPP'): { text: string; html: string } {
  const text = [`Hola ${destino.nombre},`, '', aviso.titulo, aviso.mensaje ?? '', aviso.enlace ? `\nVer en el sistema: ${aviso.enlace}` : '', `\n— ${producto}`]
    .filter((linea, i) => i !== 3 || linea)
    .join('\n');
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#eeece8;font-family:Arial,Helvetica,sans-serif;color:#111318">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td style="font-size:13px;color:#6b7079">${escapar(producto)}</td></tr>
<tr><td style="padding-top:14px;font-size:20px;font-weight:bold">${escapar(aviso.titulo)}</td></tr>
${aviso.mensaje ? `<tr><td style="padding-top:10px;font-size:14px;line-height:1.5;color:#3a3f47">${escapar(aviso.mensaje)}</td></tr>` : ''}
${aviso.enlace ? `<tr><td style="padding-top:20px"><a href="${escapar(aviso.enlace)}" style="display:inline-block;background:#0e1a2b;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:11px 18px;border-radius:9px">Ver en el sistema</a></td></tr>` : ''}
<tr><td style="padding-top:22px;font-size:12px;color:#6b7079">Recibís este email porque tenés una cuenta en ${escapar(producto)}.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

/** Correo real por SMTP. Si el envío falla, la excepción llega a quien llama (que decide si reintentar o ignorar). */
export function crearCorreoSmtp(transporte: Transporter, remitente: string): ServicioCorreo {
  return {
    async enviarRestablecimientoDePassword(destino, enlace) {
      const { text, html } = armarAviso(destino, {
        asunto: 'Restablecer tu contraseña',
        titulo: 'Restablecer tu contraseña',
        mensaje: 'Recibimos un pedido para cambiar tu contraseña. El enlace vence en una hora. Si no lo pediste vos, ignorá este mensaje.',
        enlace,
      });
      await transporte.sendMail({ from: remitente, to: `${destino.nombre} <${destino.email}>`, subject: 'Restablecer tu contraseña', text, html });
    },
    async enviarAviso(destino, aviso) {
      const { text, html } = armarAviso(destino, aviso);
      await transporte.sendMail({ from: remitente, to: `${destino.nombre} <${destino.email}>`, subject: aviso.asunto, text, html });
    },
  };
}

/** Correo por la API web de Brevo (HTTPS: funciona donde el SMTP está bloqueado). Si Brevo rechaza el envío, lanza el error. */
export function crearCorreoBrevo(claveApi: string, remitente: { email: string; nombre: string }, llamar: typeof fetch = fetch): ServicioCorreo {
  async function enviar(destino: DestinoCorreo, asunto: string, cuerpo: { text: string; html: string }): Promise<void> {
    const respuesta = await llamar('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': claveApi, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: remitente.nombre, email: remitente.email }, to: [{ email: destino.email, name: destino.nombre }], subject: asunto, htmlContent: cuerpo.html, textContent: cuerpo.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!respuesta.ok) {
      const detalle = (await respuesta.text().catch(() => '')).slice(0, 300);
      throw new Error(`Brevo rechazó el envío (${respuesta.status}): ${detalle}`);
    }
  }
  return {
    async enviarRestablecimientoDePassword(destino, enlace) {
      const aviso: AvisoCorreo = {
        asunto: 'Restablecer tu contraseña',
        titulo: 'Restablecer tu contraseña',
        mensaje: 'Recibimos un pedido para cambiar tu contraseña. El enlace vence en una hora. Si no lo pediste vos, ignorá este mensaje.',
        enlace,
      };
      await enviar(destino, aviso.asunto, armarAviso(destino, aviso));
    },
    async enviarAviso(destino, aviso) {
      await enviar(destino, aviso.asunto, armarAviso(destino, aviso));
    },
  };
}

/**
 * Reemplazo para desarrollo (sin SMTP configurado): escribe el aviso en el log. En producción nunca escribe
 * enlaces (pueden tener un token) y avisa que falta configurar el correo.
 */
export const correoPorConsola: ServicioCorreo = {
  async enviarRestablecimientoDePassword(destino, enlace) {
    if (env.NODE_ENV === 'production') {
      logger.warn({ email: destino.email }, 'Servicio de correo sin configurar: no se envió el email de recuperación');
      return;
    }
    logger.info({ email: destino.email }, `[correo simulado] Enlace de recuperación: ${enlace}`);
  },
  async enviarAviso(destino, aviso) {
    if (env.NODE_ENV === 'production') {
      logger.warn({ email: destino.email }, 'Servicio de correo sin configurar: no se envió el aviso por email');
      return;
    }
    logger.info({ email: destino.email }, `[correo simulado] ${aviso.asunto}`);
  },
};

/** Brevo (API) si hay clave; si no, SMTP si está configurado (SMTP_HOST); si no, el reemplazo por consola. */
export function crearServicioCorreo(): ServicioCorreo {
  if (env.BREVO_API_KEY) {
    if (!env.BREVO_REMITENTE) throw new Error('Con BREVO_API_KEY hay que indicar también BREVO_REMITENTE (el email verificado en Brevo).');
    return crearCorreoBrevo(env.BREVO_API_KEY, { email: env.BREVO_REMITENTE, nombre: env.BREVO_REMITENTE_NOMBRE });
  }
  if (!env.SMTP_HOST) return correoPorConsola;
  const transporte = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } } : {}),
    // Un servidor lento no debe colgar los avisos indefinidamente.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return crearCorreoSmtp(transporte, env.SMTP_FROM ?? `SurtidoAPP <${env.SMTP_USER ?? 'avisos@localhost'}>`);
}
