import { MOTIVOS_CANCELACION } from '../../dominio/pedidos.js';
import { formatearFecha, formatearImporte } from '../../utilidades/formato.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { NuevaNotificacion } from '../../servicios/notificaciones.js';
import type { PedidoDetalle } from './pedidos.servicio.js';

type Pedido = Pick<PedidoDetalle, 'id' | 'numero' | 'total' | 'fechaEntrega' | 'comercio'> & Partial<Pick<PedidoDetalle, 'creadoPor'>>;

const link = (p: Pedido): string => `/pedidos/${p.id}`;

/** Un pedido nuevo le llega al personal que lo va a confirmar (ventas, administración y el depósito) y al preventista del comercio. */
export function avisoPedidoNuevo(actor: UsuarioAutenticado, p: Pedido, preventistaId: number | null = null): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_nuevo',
    titulo: `Pedido nuevo #${p.numero}`,
    mensaje: `${p.comercio.nombre} · ${formatearImporte(p.total)}${p.fechaEntrega ? ` · entrega ${formatearFecha(p.fechaEntrega)}` : ''}`,
    link: link(p),
    destino: { roles: ['admin', 'vendedor', 'deposito'], usuarioIds: preventistaId ? [preventistaId] : [] },
    excluirUsuarioId: actor.id,
  };
}

/** Un pedido que cargó alguien de la distribuidora a nombre del comercio: el comercio se entera de quién lo cargó. */
export function avisoPedidoCargadoParaElComercio(actor: UsuarioAutenticado, p: Pedido): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_nuevo',
    titulo: `${p.creadoPor ?? 'La distribuidora'} cargó el pedido #${p.numero} a tu nombre`,
    mensaje: `${formatearImporte(p.total)}${p.fechaEntrega ? ` · entrega ${formatearFecha(p.fechaEntrega)}` : ''}. Si algo no coincide, podés cancelarlo mientras esté pendiente.`,
    link: link(p),
    destino: { comercioId: p.comercio.id },
  };
}

/** Si el comercio cancela, se entera el personal; si cancela el personal, se entera el comercio (por email también). */
export function avisoPedidoCancelado(actor: UsuarioAutenticado, p: Pedido, motivo: string | null): NuevaNotificacion {
  if (actor.rol === 'comercio') {
    return {
      distribuidoraId: actor.distribuidoraId,
      tipo: 'pedido_cancelado',
      titulo: `${p.comercio.nombre} canceló el pedido #${p.numero}`,
      mensaje: motivo,
      link: link(p),
      destino: { permiso: 'pedidos:gestionar' },
      excluirUsuarioId: actor.id,
    };
  }
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_cancelado',
    titulo: `Cancelamos tu pedido #${p.numero}`,
    mensaje: motivo ?? MOTIVOS_CANCELACION.otro,
    link: link(p),
    destino: { comercioId: p.comercio.id },
    excluirUsuarioId: actor.id,
    email: true,
  };
}

/** Un pedido quedó «a revisar»: les llega a quienes lo resuelven (ventas y administración), con el motivo. */
export function avisoARevisar(actor: UsuarioAutenticado, p: Pedido, problemas: { motivo: string; detalle: string }[], origen: 'validacion' | 'deposito'): NuevaNotificacion {
  const detalles = problemas.map((x) => x.detalle);
  const resumen = detalles.slice(0, 2).join(' · ') + (detalles.length > 2 ? ` · y ${detalles.length - 2} más` : '');
  // Crédito y deuda vencida los autoriza administración; stock y precios los resuelve ventas. El administrador ve todo.
  const motivos = new Set(problemas.map((x) => x.motivo));
  const roles: ('admin' | 'vendedor' | 'administrativo')[] = ['admin'];
  if (motivos.has('limite_credito') || motivos.has('deuda_vencida')) roles.push('administrativo');
  if (motivos.has('sin_stock') || motivos.has('precio_desactualizado') || motivos.size === 0) roles.push('vendedor');
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_a_revisar',
    titulo: origen === 'deposito' ? `Depósito avisa un problema: pedido #${p.numero}` : `A revisar: pedido #${p.numero}`,
    mensaje: `${p.comercio.nombre} · ${resumen || 'hay algo para resolver'}`,
    link: link(p),
    destino: { roles },
    excluirUsuarioId: actor.id,
  };
}

/** Un pedido se confirmó: les llega al depósito para que lo prepare. */
export function avisoParaPreparar(actor: UsuarioAutenticado, p: Pedido): NuevaNotificacion {
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_para_preparar',
    titulo: `Para preparar: pedido #${p.numero}`,
    mensaje: `${p.comercio.nombre} · ${formatearImporte(p.total)}${p.fechaEntrega ? ` · entrega ${formatearFecha(p.fechaEntrega)}` : ''}`,
    link: link(p),
    destino: { roles: ['deposito'] },
    excluirUsuarioId: actor.id,
  };
}

/** Un pedido quedó preparado: les llega a los repartidores, con a quién se lo llevan y cuándo. */
export function avisoParaRepartir(actor: UsuarioAutenticado, p: Pedido): NuevaNotificacion {
  const donde = [p.comercio.nombre, p.comercio.direccion].filter(Boolean).join(' · ');
  return {
    distribuidoraId: actor.distribuidoraId,
    tipo: 'pedido_para_repartir',
    titulo: `Para repartir: pedido #${p.numero}`,
    mensaje: `${donde}${p.fechaEntrega ? ` · entrega ${formatearFecha(p.fechaEntrega)}` : ''}`,
    link: link(p),
    destino: { roles: ['repartidor'] },
    excluirUsuarioId: actor.id,
  };
}

/** Cambios de estado que le interesan al comercio. */
export function avisoEstadoPedido(
  actor: UsuarioAutenticado,
  p: Pedido,
  estado: 'revisar' | 'confirmado' | 'preparado' | 'entregado',
): NuevaNotificacion {
  const base = { distribuidoraId: actor.distribuidoraId, tipo: 'pedido_estado' as const, estilo: `pedido_${estado}`, link: link(p), destino: { comercioId: p.comercio.id }, excluirUsuarioId: actor.id };
  switch (estado) {
    case 'confirmado':
      return {
        ...base,
        titulo: `Confirmamos tu pedido #${p.numero}`,
        mensaje: p.fechaEntrega ? `Te lo entregamos el ${formatearFecha(p.fechaEntrega)}.` : 'Te avisamos cuando esté listo para el reparto.',
        email: true,
      };
    case 'revisar':
      return { ...base, titulo: `Estamos revisando tu pedido #${p.numero}`, mensaje: 'Hay algo para resolver antes de confirmarlo. La distribuidora se va a comunicar con vos.' };
    case 'preparado':
      return { ...base, titulo: `Tu pedido #${p.numero} está preparado`, mensaje: 'Sale en el próximo reparto.' };
    case 'entregado':
      return { ...base, titulo: `Entregamos tu pedido #${p.numero}`, mensaje: `Total: ${formatearImporte(p.total)}.` };
  }
}
