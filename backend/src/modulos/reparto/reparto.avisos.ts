import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { NuevaNotificacion } from '../../servicios/notificaciones.js';

interface PedidoAvisado {
  id: number;
  numero: number;
  comercioId: number;
}

/** El repartidor salió a repartir: el comercio sabe que su pedido ya está en camino. */
export function avisoEnCamino(actor: UsuarioAutenticado, p: PedidoAvisado): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_en_camino',
    titulo: `Tu pedido #${p.numero} salió a reparto`,
    mensaje: 'Hoy te lo entregamos. Te avisamos cuando sea tu turno.',
    link: `/pedidos/${p.id}`,
    destino: { comercioId: p.comercioId },
    excluirUsuarioId: actor.id,
  };
}

/** Por qué un pedido salió del recorrido sin entregarse (lo mismo que dice la notificación; se guarda para mostrarlo en el pedido). */
export const MOTIVO_RECORRIDO_TERMINADO = 'El reparto se detuvo.';
export const MOTIVO_QUITADO_DEL_RECORRIDO = 'Lo dejamos para más adelante.';

/** El repartidor detuvo el recorrido antes de llegar: el comercio sabe que su pedido no va a llegar por ahora. */
export function avisoRepartoDetenido(actor: UsuarioAutenticado, p: PedidoAvisado): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_reparto_detenido',
    titulo: `Tu pedido #${p.numero} no sale por ahora`,
    mensaje: `${MOTIVO_RECORRIDO_TERMINADO} Te avisamos cuando se retome.`,
    link: `/pedidos/${p.id}`,
    destino: { comercioId: p.comercioId },
    excluirUsuarioId: actor.id,
  };
}

/** El repartidor sacó este pedido del recorrido (lo deja para más adelante). */
export function avisoQuitadoDelRecorrido(actor: UsuarioAutenticado, p: PedidoAvisado): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_reparto_detenido',
    titulo: `Tu pedido #${p.numero} no sale por ahora`,
    mensaje: `${MOTIVO_QUITADO_DEL_RECORRIDO} Te avisamos cuando salga.`,
    link: `/pedidos/${p.id}`,
    destino: { comercioId: p.comercioId },
    excluirUsuarioId: actor.id,
  };
}

/** Es la próxima entrega: el comercio puede tener a alguien para recibir. */
export function avisoProximo(actor: UsuarioAutenticado, p: PedidoAvisado): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_proximo',
    titulo: `Sos la próxima entrega: pedido #${p.numero}`,
    mensaje: 'El repartidor va hacia tu local. Tené a alguien para recibirlo.',
    link: `/pedidos/${p.id}`,
    destino: { comercioId: p.comercioId },
    excluirUsuarioId: actor.id,
  };
}
