import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { hoyArgentina, sumarDias } from '../../dominio/fechas.js';
import { ESTADOS_EN_CURSO, evaluarCredito, MOTIVOS_AUTORIZABLES, type EstadoPedido, type MotivoAutorizable } from '../../dominio/pedidos.js';
import type { Cliente, Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { precioVigenteSql } from '../promociones/precio-vigente.js';
import { conflicto, datosInvalidos, noEncontrado, prohibido } from '../../errores.js';
import { tienePermiso } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { bloquearComercio, reimputarPagos } from '../cobranzas/imputacion.js';
import { avisoStockBajo, registrarMovimiento, type ResultadoMovimiento } from '../stock/stock.servicio.js';
import { avisarProximaParada } from '../reparto/reparto.servicio.js';
import { avisoARevisar, avisoEstadoPedido, avisoParaPreparar, avisoParaRepartir } from './pedidos.avisos.js';
import type { DatosEditarPedido, DatosProblemaDeDeposito, OpcionesConfirmar } from './gestion.esquemas.js';
import {
  ajustarReserva,
  bloquearProductos,
  cambiarEstado,
  consultarCredito,
  formatearPesos,
  liberarReserva,
  recalcularTotales,
} from './pedidos.comun.js';
import type { PedidoDetalle, ServicioPedidos } from './pedidos.servicio.js';

type Motivo = 'sin_stock' | 'limite_credito' | 'precio_desactualizado' | 'deuda_vencida';

interface Problema {
  motivo: Motivo;
  detalle: string;
  lineaId: number | null;
  cantidadFaltante: number | null;
  /** Monto afectado, en centavos (alimenta el reporte "por qué se pierden ventas"). */
  montoCent: number;
}

export interface ResultadoConfirmacion {
  /** true si el pedido quedó confirmado; false si quedó (o sigue) en revisión. */
  confirmado: boolean;
  pedido: PedidoDetalle;
}

const NOMBRE_MOTIVO: Record<MotivoAutorizable, string> = { limite_credito: 'límite de crédito', deuda_vencida: 'deuda vencida' };

/** Gestión de pedidos por parte de la distribuidora: confirmar (con validaciones), preparar, entregar y editar. */
export class ServicioGestionPedidos {
  constructor(
    private readonly pool: Pool,
    private readonly pedidos: ServicioPedidos,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  /**
   * Confirma un pedido pendiente o en revisión. Valida stock, límite de crédito, deuda vencida y precios:
   * si todo está bien, RESERVA el stock y lo deja "confirmado"; si algo falla, queda en "revisar" con un
   * motivo por cada problema. El personal puede resolver una revisión ajustando cantidades, actualizando
   * precios o autorizando una excepción de crédito, y volviendo a confirmar.
   */
  async confirmar(actor: UsuarioAutenticado, id: number, opciones: OpcionesConfirmar, ip: string | null): Promise<ResultadoConfirmacion> {
    // Quién puede hacer qué al confirmar: cualquiera con permiso de confirmar solo confirma (con los controles puestos);
    // tocar cantidades o precios es de quien gestiona pedidos y autorizar excepciones de crédito, de administración.
    if ((opciones.ajustes?.length || opciones.actualizarPrecios) && !tienePermiso(actor.rol, 'pedidos:gestionar')) {
      throw prohibido('Cambiar cantidades o precios de un pedido lo hace ventas o administración.');
    }
    if (opciones.autorizar?.length && !tienePermiso(actor.rol, 'pedidos:autorizar')) {
      throw prohibido('Autorizar una excepción de crédito lo hace administración.');
    }
    if (!opciones.ajustes?.length && !opciones.actualizarPrecios && !opciones.autorizar?.length && !(['pedidos:confirmar', 'pedidos:gestionar', 'pedidos:autorizar'] as const).some((p) => tienePermiso(actor.rol, p))) {
      throw prohibido();
    }
    const autorizados = new Set<MotivoAutorizable>(opciones.autorizar ?? []);

    let estadoAnterior: EstadoPedido = 'pendiente';
    const confirmado = await enTransaccion(this.pool, async (c) => {
      const pedido = await this.bloquearPedido(c, actor, id);
      estadoAnterior = pedido.estado;
      // Las excepciones ya autorizadas antes (por otra persona) siguen valiendo.
      for (const m of pedido.excepciones) if ((MOTIVOS_AUTORIZABLES as readonly string[]).includes(m)) autorizados.add(m as MotivoAutorizable);
      if (opciones.autorizar?.length) await c.query('UPDATE pedidos SET excepciones_autorizadas = $2 WHERE id = $1', [id, [...autorizados]]);
      if (pedido.estado !== 'pendiente' && pedido.estado !== 'revisar') {
        throw conflicto(`El pedido está ${pedido.estado === 'cancelado' ? 'cancelado' : pedido.estado}: solo se pueden confirmar pedidos pendientes o en revisión.`, 'TRANSICION_NO_PERMITIDA');
      }

      // 1) Ajustes manuales de cantidades (quitar o reducir líneas) y actualización de precios.
      if (opciones.ajustes?.length) {
        const { rows: propias } = await c.query<{ id: number }>('SELECT id FROM detalle_pedido WHERE pedido_id = $1', [id]);
        const idsPropios = new Set(propias.map((r) => r.id));
        for (const a of opciones.ajustes) {
          if (!idsPropios.has(a.lineaId)) throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'ajustes', mensaje: `La línea ${a.lineaId} no pertenece a este pedido` }]);
          if (a.cantidad === 0) {
            // Las incidencias de la línea quitada se cierran y se desvinculan (conservan el motivo y el monto).
            await c.query(
              'UPDATE pedido_incidencias SET resuelta = TRUE, resuelta_por = $2, resuelta_en = NOW(), detalle_pedido_id = NULL WHERE detalle_pedido_id = $1 AND NOT resuelta',
              [a.lineaId, actor.id],
            );
            await c.query('UPDATE pedido_incidencias SET detalle_pedido_id = NULL WHERE detalle_pedido_id = $1', [a.lineaId]);
            await c.query('DELETE FROM detalle_pedido WHERE id = $1', [a.lineaId]);
          } else await c.query('UPDATE detalle_pedido SET cantidad = $2 WHERE id = $1', [a.lineaId, a.cantidad]);
        }
        const { rows: restantes } = await c.query('SELECT 1 FROM detalle_pedido WHERE pedido_id = $1', [id]);
        if (restantes.length === 0) {
          throw datosInvalidos('No podés dejar el pedido sin productos. Si no se puede entregar nada, cancelalo.', [{ campo: 'ajustes', mensaje: 'El pedido quedaría vacío' }]);
        }
      }
      if (opciones.actualizarPrecios) {
        await c.query(
          `UPDATE detalle_pedido d SET precio_unitario = ${precioVigenteSql('p')} FROM productos p WHERE p.id = d.producto_id AND d.pedido_id = $1`,
          [id],
        );
      }
      if (opciones.ajustes?.length || opciones.actualizarPrecios) await recalcularTotales(c, id);

      // 2) Validaciones, con los productos bloqueados para que dos pedidos no se queden con el mismo stock.
      const lineas = await bloquearProductos(c, id);
      const { rows: totalFila } = await c.query<{ total: string }>('SELECT total FROM pedidos WHERE id = $1', [id]);
      const totalCent = pesosACentavos(totalFila[0]!.total);
      const problemas: Problema[] = [];

      for (const l of lineas) {
        const disponible = l.stock - l.stockReservado;
        if (disponible < l.cantidad) {
          const faltante = l.cantidad - Math.max(0, disponible);
          problemas.push({
            motivo: 'sin_stock',
            lineaId: l.lineaId,
            cantidadFaltante: faltante,
            montoCent: faltante * pesosACentavos(l.precioPedido),
            detalle: `Stock insuficiente de ${l.nombre}: pidió ${l.cantidad} y hay ${Math.max(0, disponible)}.`,
          });
        }
        if (pesosACentavos(l.precioPedido) !== pesosACentavos(l.precioActual)) {
          problemas.push({
            motivo: 'precio_desactualizado',
            lineaId: l.lineaId,
            cantidadFaltante: null,
            montoCent: Math.abs(pesosACentavos(l.precioActual) - pesosACentavos(l.precioPedido)) * l.cantidad,
            detalle: `El precio de ${l.nombre} cambió de ${formatearPesos(pesosACentavos(l.precioPedido))} a ${formatearPesos(pesosACentavos(l.precioActual))} desde que se hizo el pedido.`,
          });
        }
      }

      const credito = await consultarCredito(c, pedido.comercioId, id);
      if (!autorizados.has('limite_credito')) {
        const evaluacion = evaluarCredito({ saldo: credito.saldo, comprometido: credito.comprometido, total: totalCent, limite: credito.limite });
        if (evaluacion.excede) {
          problemas.push({
            motivo: 'limite_credito',
            lineaId: null,
            cantidadFaltante: null,
            montoCent: totalCent,
            detalle:
              credito.limite === 0
                ? 'El comercio es de solo contado: el pedido se entrega contra pago.'
                : `Con este pedido la deuda del comercio llegaría a ${formatearPesos(evaluacion.exposicion)} y su límite es ${formatearPesos(credito.limite ?? 0)}.`,
          });
        }
      }
      if (!autorizados.has('deuda_vencida') && credito.vencido > 0) {
        problemas.push({ motivo: 'deuda_vencida', lineaId: null, cantidadFaltante: null, montoCent: credito.vencido, detalle: `El comercio tiene ${formatearPesos(credito.vencido)} de deuda vencida.` });
      }

      // 3) Se sincronizan las incidencias abiertas: las que ya no aplican se cierran y se agregan las nuevas.
      const { rows: abiertas } = await c.query<{ id: number; motivo: string; detalle_pedido_id: number | null }>(
        'SELECT id, motivo, detalle_pedido_id FROM pedido_incidencias WHERE pedido_id = $1 AND NOT resuelta',
        [id],
      );
      const clave = (motivo: string, lineaId: number | null): string => `${motivo}:${lineaId ?? 0}`;
      const vigentes = new Set(problemas.map((p) => clave(p.motivo, p.lineaId)));
      const yaAbiertas = new Set(abiertas.map((a) => clave(a.motivo, a.detalle_pedido_id)));
      const resueltas = abiertas.filter((a) => !vigentes.has(clave(a.motivo, a.detalle_pedido_id))).map((a) => a.id);
      if (resueltas.length > 0) {
        await c.query('UPDATE pedido_incidencias SET resuelta = TRUE, resuelta_por = $2, resuelta_en = NOW() WHERE id = ANY($1::int[])', [resueltas, actor.id]);
      }
      for (const p of problemas.filter((x) => !yaAbiertas.has(clave(x.motivo, x.lineaId)))) {
        await c.query(
          `INSERT INTO pedido_incidencias (distribuidora_id, pedido_id, detalle_pedido_id, motivo, detalle, cantidad_faltante, monto_afectado)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [actor.distribuidoraId, id, p.lineaId, p.motivo, p.detalle, p.cantidadFaltante, centavosAPesos(p.montoCent)],
        );
      }

      // 4) Resultado: a revisión (con el motivo) o confirmado con el stock reservado.
      if (problemas.length > 0) {
        if (pedido.estado === 'pendiente') {
          const motivos = [...new Set(problemas.map((p) => p.motivo))].map((m) => m.replace(/_/g, ' ')).join(', ');
          await cambiarEstado(c, actor, id, 'pendiente', 'revisar', `Requiere revisión: ${motivos}`);
        }
        return false;
      }
      await ajustarReserva(c, lineas, 1);
      const notas = [
        opciones.ajustes?.length ? 'cantidades ajustadas' : null,
        opciones.actualizarPrecios ? 'precios actualizados' : null,
        autorizados.size > 0 ? `autorizado: ${[...autorizados].map((m) => NOMBRE_MOTIVO[m]).join(', ')}` : null,
        opciones.comentario ?? null,
      ].filter(Boolean);
      await cambiarEstado(c, actor, id, pedido.estado, 'confirmado', notas.length ? notas.join(' · ') : null);
      return true;
    });

    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: confirmado ? 'pedido.confirmar' : 'pedido.revisar',
      entidad: 'pedido',
      entidadId: id,
      datos: { autorizados: [...autorizados], ajustes: opciones.ajustes?.length ?? 0, actualizarPrecios: opciones.actualizarPrecios ?? false },
      ip,
    });
    const detalle = await this.pedidos.obtener(actor, id);
    // Al comercio se le avisa al confirmarse, o la primera vez que pasa a revisión (no en cada intento de revalidar).
    if (confirmado) {
      await this.notificaciones.notificar(avisoEstadoPedido(actor, detalle, 'confirmado'));
      await this.notificaciones.notificar(avisoParaPreparar(actor, detalle));
    }
    else if (estadoAnterior === 'pendiente') {
      await this.notificaciones.notificar(avisoEstadoPedido(actor, detalle, 'revisar'));
      // Y a quienes lo resuelven, con el motivo.
      const { rows: abiertas } = await this.pool.query<{ motivo: string; detalle: string }>('SELECT motivo, detalle FROM pedido_incidencias WHERE pedido_id = $1 AND NOT resuelta ORDER BY id', [id]);
      await this.notificaciones.notificar(avisoARevisar(actor, detalle, abiertas, 'validacion'));
    }
    return { confirmado, pedido: detalle };
  }

  /** Confirmado → preparado: la mercadería está lista para salir en el reparto. */
  async preparar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<PedidoDetalle> {
    await enTransaccion(this.pool, async (c) => {
      const pedido = await this.bloquearPedido(c, actor, id);
      if (pedido.estado !== 'confirmado') throw conflicto('Solo se pueden preparar pedidos confirmados.', 'TRANSICION_NO_PERMITIDA');
      await cambiarEstado(c, actor, id, 'confirmado', 'preparado', null);
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'pedido.preparar', entidad: 'pedido', entidadId: id, ip });
    const detalle = await this.pedidos.obtener(actor, id);
    await this.notificaciones.notificar(avisoEstadoPedido(actor, detalle, 'preparado'));
    await this.notificaciones.notificar(avisoParaRepartir(actor, detalle));
    return detalle;
  }

  /**
   * El depósito cuenta la mercadería de un pedido confirmado y avisa que no alcanza. En UNA transacción: libera la
   * reserva del pedido, ajusta el stock de cada producto al valor contado (con motivo y número de pedido, para el
   * historial y la auditoría), deja la incidencia de falta de stock y devuelve el pedido a «a revisar» para que lo
   * resuelva quien corresponde (ventas o administración). El depósito no decide qué pasa con el pedido.
   *
   * Solo se avisa de ESTE pedido. Si lo contado es menos que lo que otros pedidos confirmados tienen reservado, el stock
   * se deja en lo reservado por esos pedidos (el mínimo que no rompe sus reservas) y ellos siguen confirmados: cuando le
   * toque el turno a cada uno, el depósito cuenta de nuevo y avisa su faltante. Se devuelven las advertencias para mostrarlas.
   */
  async avisarProblema(actor: UsuarioAutenticado, id: number, datos: DatosProblemaDeDeposito, ip: string | null): Promise<PedidoDetalle & { advertencias: string[] }> {
    const advertencias: string[] = [];
    const movimientos: ResultadoMovimiento[] = [];
    const motivos: string[] = [];
    const problemas: { motivo: string; detalle: string }[] = [];
    await enTransaccion(this.pool, async (c) => {
      const pedido = await this.bloquearPedido(c, actor, id);
      if (pedido.estado !== 'confirmado') throw conflicto('Solo se puede avisar un problema en un pedido confirmado que todavía no se preparó.', 'TRANSICION_NO_PERMITIDA');

      const lineas = await bloquearProductos(c, id);
      const porLinea = new Map(lineas.map((l) => [l.lineaId, l]));
      if (new Set(datos.lineas.map((l) => l.lineaId)).size !== datos.lineas.length) {
        throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'lineas', mensaje: 'Un producto está repetido' }]);
      }
      for (const l of datos.lineas) {
        if (!porLinea.has(l.lineaId)) throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'lineas', mensaje: `La línea ${l.lineaId} no pertenece a este pedido` }]);
      }
      const afectadas = datos.lineas.filter((l) => l.stockContado < porLinea.get(l.lineaId)!.cantidad);
      if (afectadas.length === 0) {
        throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'lineas', mensaje: 'Lo que contaste alcanza para el pedido: si todo está bien, marcalo como preparado' }]);
      }

      // La mercadería de este pedido deja de estar reservada: se ajusta el stock y se devuelve a revisión.
      await liberarReserva(c, id);
      // Con la reserva de este pedido ya liberada, lo que queda reservado es de OTROS pedidos.
      for (const l of await bloquearProductos(c, id)) porLinea.set(l.lineaId, l);
      const nota = datos.nota ? ` Nota: ${datos.nota}` : '';
      for (const l of datos.lineas) {
        const linea = porLinea.get(l.lineaId)!;
        // Otros pedidos confirmados reservan más de lo contado: no se los toca; el stock queda en lo que ellos reservan.
        const stockNuevo = Math.max(l.stockContado, linea.stockReservado);
        const quedaReservadoDeMas = stockNuevo > l.stockContado;
        if (quedaReservadoDeMas) {
          advertencias.push(`De ${linea.nombre} contaste ${l.stockContado}, pero otros pedidos confirmados tienen reservadas ${linea.stockReservado}: el stock quedó en ${stockNuevo} y esos pedidos siguen confirmados. Al preparar cada uno, contá de nuevo y avisá su faltante.`);
        }
        const diferencia = stockNuevo - linea.stock;
        if (diferencia !== 0) {
          movimientos.push(
            await registrarMovimiento(c, {
              distribuidoraId: actor.distribuidoraId,
              productoId: linea.productoId,
              tipo: 'ajuste',
              cantidad: diferencia,
              usuarioId: actor.id,
              pedidoId: id,
              motivo: `Ajuste desde depósito (pedido #${pedido.numero}): se contaron ${l.stockContado}${quedaReservadoDeMas ? `; quedó en ${stockNuevo} porque otros pedidos confirmados lo tienen reservado` : ''}.${nota}`.slice(0, 300),
            }),
          );
        }
      }
      for (const l of afectadas) {
        const linea = porLinea.get(l.lineaId)!;
        const faltante = linea.cantidad - l.stockContado;
        const detalle = `Stock insuficiente de ${linea.nombre}: pidió ${linea.cantidad} y el depósito contó ${l.stockContado}.${nota}`;
        motivos.push(`faltan ${faltante} de ${linea.nombre}`);
        problemas.push({ motivo: 'sin_stock', detalle: `Faltan ${faltante} de ${linea.nombre} (pidió ${linea.cantidad}, el depósito contó ${l.stockContado})` });
        await c.query(
          `INSERT INTO pedido_incidencias (distribuidora_id, pedido_id, detalle_pedido_id, motivo, detalle, cantidad_faltante, monto_afectado)
           VALUES ($1, $2, $3, 'sin_stock', $4, $5, $6)`,
          [actor.distribuidoraId, id, l.lineaId, detalle.slice(0, 500), faltante, centavosAPesos(faltante * pesosACentavos(linea.precioPedido))],
        );
      }
      await cambiarEstado(c, actor, id, 'confirmado', 'revisar', `El depósito avisó un problema de stock: ${motivos.join(', ')}.${nota}`.slice(0, 500));
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'pedido.problema_deposito',
      entidad: 'pedido',
      entidadId: id,
      datos: { lineas: datos.lineas, nota: datos.nota ?? null },
      ip,
    });
    const detalle = await this.pedidos.obtener(actor, id);
    await this.notificaciones.notificar(avisoEstadoPedido(actor, detalle, 'revisar'));
    await this.notificaciones.notificar(avisoARevisar(actor, detalle, problemas, 'deposito'));
    for (const m of movimientos.filter((x) => x.cruzoMinimo)) await this.notificaciones.notificar(avisoStockBajo(actor.distribuidoraId, m));
    return { ...detalle, advertencias };
  }

  /**
   * Preparado → entregado. En UNA transacción: descuenta el stock de cada producto (consumiendo la reserva),
   * registra el débito en la cuenta corriente del comercio con su vencimiento y cambia el estado. Si algo falla,
   * no se aplica nada.
   */
  async entregar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<PedidoDetalle> {
    const movimientos: ResultadoMovimiento[] = [];
    await enTransaccion(this.pool, async (c) => {
      const pedido = await this.bloquearPedido(c, actor, id);
      if (pedido.estado !== 'preparado') throw conflicto('Solo se pueden entregar pedidos preparados.', 'TRANSICION_NO_PERMITIDA');

      const { rows: lineas } = await c.query<{ producto_id: number; cantidad: number }>(
        'SELECT producto_id, cantidad FROM detalle_pedido WHERE pedido_id = $1 ORDER BY producto_id',
        [id],
      );
      for (const l of lineas) {
        const movimiento = await registrarMovimiento(c, {
          distribuidoraId: actor.distribuidoraId,
          productoId: l.producto_id,
          tipo: 'egreso_pedido',
          cantidad: -l.cantidad,
          consumirReserva: l.cantidad,
          usuarioId: actor.id,
          pedidoId: id,
          motivo: 'Entrega de pedido',
        });
        movimientos.push(movimiento);
      }

      const { rows: dist } = await c.query<{ plazo_pago_dias: number }>('SELECT plazo_pago_dias FROM distribuidoras WHERE id = $1', [actor.distribuidoraId]);
      const vencimiento = sumarDias(hoyArgentina(new Date()), dist[0]!.plazo_pago_dias);
      await c.query(
        `INSERT INTO movimientos_cuenta (distribuidora_id, comercio_id, tipo, origen, importe, pedido_id, fecha_vencimiento, concepto, usuario_id)
         VALUES ($1, $2, 'debito', 'pedido', $3, $4, $5, $6, $7)`,
        [actor.distribuidoraId, pedido.comercioId, pedido.total, id, vencimiento, `Pedido #${pedido.numero}`, actor.id],
      );
      // La deuda nueva se cubre con los pagos a cuenta que el comercio tuviera (saldo a favor).
      await bloquearComercio(c, actor.distribuidoraId, pedido.comercioId);
      await reimputarPagos(c, pedido.comercioId);
      await cambiarEstado(c, actor, id, 'preparado', 'entregado', null);
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'pedido.entregar', entidad: 'pedido', entidadId: id, ip });
    const detalle = await this.pedidos.obtener(actor, id);
    await this.notificaciones.notificar(avisoEstadoPedido(actor, detalle, 'entregado'));
    // Si el repartidor ya salió a repartir, se avisa a la próxima parada que es su turno.
    await avisarProximaParada(this.pool, this.notificaciones, actor, id);
    for (const m of movimientos.filter((x) => x.cruzoMinimo)) await this.notificaciones.notificar(avisoStockBajo(actor.distribuidoraId, m));
    return detalle;
  }

  /** Cambia la fecha de entrega o las observaciones de un pedido en curso. */
  async editar(actor: UsuarioAutenticado, id: number, datos: DatosEditarPedido, ip: string | null): Promise<PedidoDetalle> {
    if (datos.fechaEntrega && datos.fechaEntrega < hoyArgentina(new Date())) {
      throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'fechaEntrega', mensaje: 'La fecha de entrega no puede ser anterior a hoy' }]);
    }
    await enTransaccion(this.pool, async (c) => {
      const pedido = await this.bloquearPedido(c, actor, id);
      if (!ESTADOS_EN_CURSO.includes(pedido.estado)) throw conflicto('Solo se pueden modificar pedidos en curso.', 'TRANSICION_NO_PERMITIDA');
      if (datos.fechaEntrega !== undefined) await c.query('UPDATE pedidos SET fecha_entrega = $2 WHERE id = $1', [id, datos.fechaEntrega]);
      if (datos.observaciones !== undefined) await c.query('UPDATE pedidos SET observaciones = $2 WHERE id = $1', [id, datos.observaciones]);
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'pedido.editar', entidad: 'pedido', entidadId: id, datos: { ...datos }, ip });
    return this.pedidos.obtener(actor, id);
  }

  /** Cantidad de pedidos en cada estado en curso (para la insignia del menú y el tablero). */
  async contadores(actor: UsuarioAutenticado): Promise<Record<'pendiente' | 'revisar' | 'confirmado' | 'preparado', number>> {
    const { rows } = await this.pool.query(
      "SELECT estado, COUNT(*) AS n FROM pedidos WHERE distribuidora_id = $1 AND estado IN ('pendiente', 'revisar', 'confirmado', 'preparado') GROUP BY estado",
      [actor.distribuidoraId],
    );
    const resultado = { pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 };
    for (const r of rows) resultado[r.estado as keyof typeof resultado] = Number(r.n);
    return resultado;
  }

  private async bloquearPedido(
    c: Cliente,
    actor: UsuarioAutenticado,
    id: number,
  ): Promise<{ estado: EstadoPedido; comercioId: number; numero: number; total: string; excepciones: string[] }> {
    const { rows } = await c.query(
      'SELECT estado, comercio_id, numero, total, excepciones_autorizadas FROM pedidos WHERE id = $1 AND distribuidora_id = $2 FOR UPDATE',
      [id, actor.distribuidoraId],
    );
    // Un pedido de otra distribuidora se trata como inexistente.
    if (!rows[0]) throw noEncontrado('El pedido');
    return { estado: rows[0].estado, comercioId: rows[0].comercio_id, numero: rows[0].numero, total: rows[0].total, excepciones: rows[0].excepciones_autorizadas };
  }
}
