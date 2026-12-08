// Genera un par de claves VAPID para las notificaciones push. Copiarlas al archivo .env (nunca versionarlas).
import webpush from 'web-push';

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log('Agregá estas líneas al archivo .env:\n');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('VAPID_SUBJECT=mailto:tu-email@tu-dominio.com');
