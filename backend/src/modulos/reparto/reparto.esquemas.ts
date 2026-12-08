import { z } from 'zod';
import { esquemaFecha, esquemaIdNumerico, vacioANulo } from '../../utilidades/esquemas.js';

export const esquemaFechaDeReparto = z.object({ fecha: esquemaFecha });

/** Pedidos con los que se arranca el recorrido, en el orden en que se van a hacer. */
export const esquemaIniciarReparto = z
  .object({ pedidoIds: z.array(esquemaIdNumerico).min(1, 'Elegí al menos un pedido').max(200, 'Hay demasiadas paradas') })
  .strict()
  .refine((d) => new Set(d.pedidoIds).size === d.pedidoIds.length, { message: 'Hay pedidos repetidos en la lista', path: ['pedidoIds'] });

/** Pedidos de un recorrido (para pausarlo o terminarlo). */
export const esquemaPedidosDelRecorrido = z
  .object({ pedidoIds: z.array(esquemaIdNumerico).min(1, 'Elegí al menos un pedido').max(200, 'Hay demasiadas paradas') })
  .strict();

export const esquemaQuitarDelRecorrido = z.object({ pedidoId: esquemaIdNumerico }).strict();

/** Ubicar el depósito por una dirección: sin «direccion» se usa la guardada o el domicilio comercial; vacía, vuelve al domicilio comercial. */
export const esquemaUbicarSalida = z
  .object({ direccion: z.preprocess(vacioANulo, z.string().trim().max(200, 'La dirección es demasiado larga').nullable()).optional() })
  .strict();

export const esquemaSalida = z
  .object({
    latitud: z.coerce.number().min(-90, 'La latitud no es válida').max(90, 'La latitud no es válida'),
    longitud: z.coerce.number().min(-180, 'La longitud no es válida').max(180, 'La longitud no es válida'),
  })
  .strict();
