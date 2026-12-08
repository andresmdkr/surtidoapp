import { env } from '../../config/env.js';
import { crearServicioCorreo } from '../../servicios/correo.js';

/** Manda un email de prueba con la configuración actual: npm run correo:probar -- destino@ejemplo.com */
const email = process.argv[2];
if (!email) {
  console.error('Indicá el email de destino: npm run correo:probar -- destino@ejemplo.com');
  process.exit(1);
}
const medio = env.BREVO_API_KEY ? 'Brevo (API)' : env.SMTP_HOST ? 'SMTP' : 'ninguno (solo se escribiría en el log)';
console.log(`Medio de envío: ${medio}`);
if (medio.startsWith('ninguno')) process.exit(1);
await crearServicioCorreo().enviarAviso({ email, nombre: 'Prueba' }, { asunto: 'Prueba de correo de SurtidoAPP', titulo: 'El correo funciona', mensaje: 'Si lo estás leyendo, SurtidoAPP puede enviar emails.', enlace: null });
console.log(`Enviado a ${email}. Revisá la bandeja (y la carpeta de spam).`);
