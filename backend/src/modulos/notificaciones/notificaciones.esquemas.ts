import { z } from 'zod';
import { ESTILOS_DE_AVISO } from '../../servicios/muestras-de-avisos.js';
import { esquemaPaginacion } from '../../utilidades/esquemas.js';

export const esquemaFiltrosNotificaciones = esquemaPaginacion.extend({
  limite: z.coerce.number().int().min(1).max(50).default(20),
  /** `no_leidas` trae solo las que faltan leer. */
  estado: z.enum(['todas', 'no_leidas']).default('todas'),
});

const clave = z.string().min(8).max(256).regex(/^[A-Za-z0-9_-]+={0,2}$/, 'La clave de la suscripción no es válida');

/** Suscripción que entrega el navegador (`PushSubscription.toJSON()`). */
export const esquemaSuscripcionPush = z.object({
  endpoint: z
    .string()
    .url('El endpoint no es válido')
    .max(2048)
    .refine((u) => u.startsWith('https://'), 'El endpoint tiene que ser https'),
  keys: z.object({ p256dh: clave, auth: clave }),
});

export const esquemaBajaPush = z.object({ endpoint: z.string().url().max(2048) });

export const esquemaPruebaPush = z.object({ estilo: z.enum(ESTILOS_DE_AVISO, { errorMap: () => ({ message: 'Ese tipo de aviso no existe' }) }).default('prueba') });

export type FiltrosNotificaciones = z.infer<typeof esquemaFiltrosNotificaciones>;
export type DatosSuscripcionPush = z.infer<typeof esquemaSuscripcionPush>;
