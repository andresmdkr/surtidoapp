import { proximaFechaDeEntrega } from '../../dominio/entregas.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { calcularTotales, ESTADOS_CON_RESERVA, MOTIVOS_CANCELACION, puedeCancelar, type CodigoCancelacion, type EstadoPedido } from '../../dominio/pedidos.js';
import type { Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { precioVigenteSql } from '../promociones/precio-vigente.js';
import { conflicto, datosInvalidos, ErrorApp, noEncontrado, prohibido } from '../../errores.js';
import { carteraDe, tienePermiso } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { armarPagina, escaparLike, inicioDelDia, inicioDelDiaSiguiente, type Pagina } from '../../utilidades/esquemas.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { avisoPedidoCancelado, avisoPedidoCargadoParaElComercio, avisoPedidoNuevo } from './pedidos.avisos.js';
import { cambiarEstado, consultarCredito, liberarReserva } from './pedidos.comun.js';
import { MAX_CANTIDAD, type DatosCrearPedido, type FiltrosPedidos } from './pedidos.esquemas.js';

export interface PedidoResumen {
  id: number;
  numero: number;
  estado: EstadoPedido;
  fechaEntrega: string | null;
  total: string;
  cantidadLineas: number;
  creadoEn: Date;
  comercio: { id: number; nombre: string; zona: string | null; direccion: string | null; telefono: string | null };
  /** Motivos de las incidencias abiertas (por qué un pedido está en revisión). */
  motivos: string[];
  /** Quién lo cargó: el propio comercio o alguien de la distribuidora (por ejemplo, el preventista en la visita). */
  cargadoPor: { id: number; nombre: string; esComercio: boolean } | null;
  /** Solo en la lista del preventista: la comisión que le deja este pedido (si es suyo y tiene porcentaje cargado). */
  miComision?: ComisionDelPedido | null;
}

/**
 * Comisión del preventista por un pedido: su porcentaje sobre el total (la misma cuenta que su resumen y el reporte).
 * «ganada» si ya se entregó, «estimada» si sigue en curso (cuenta recién al entregarse) y «sin_comision» si se canceló.
 */
export interface ComisionDelPedido {
  porcentaje: number;
  monto: string;
  situacion: 'ganada' | 'estimada' | 'sin_comision';
}

export function comisionDelPedido(total: string, porcentaje: string | number | null, estado: EstadoPedido): ComisionDelPedido | null {
  if (porcentaje === null) return null;
  const pct = Number(porcentaje);
  if (estado === 'cancelado') return { porcentaje: pct, monto: '0.00', situacion: 'sin_comision' };
  return { porcentaje: pct, monto: centavosAPesos(Math.round((pesosACentavos(total) * pct) / 100)), situacion: estado === 'entregado' ? 'ganada' : 'estimada' };
}

export interface LineaPedido {
  id: number;
  producto: { id: number; nombre: string; codigo: string | null; unidadVenta: string; unidadesPorBulto: number; imagenUrl: string | null };
  cantidad: number;
  /** Precio por unidad de venta con IVA, tal como era al hacer el pedido. */
  precioUnitario: string;
  alicuotaIva: number;
  subtotal: string;
  /** Solo para el personal: stock libre y precio vigente del producto. */
  stockDisponible?: number;
  precioActual?: string;
}

export interface PedidoDetalle extends PedidoResumen {
  observaciones: string | null;
  creadoPor: string | null;
  subtotalNeto: string;
  totalIva: string;
  lineas: LineaPedido[];
  historial: { estado: EstadoPedido; fecha: Date; usuarioNombre: string | null; comentario: string | null }[];
  incidencias: { id: number; lineaId: number | null; motivo: string; detalle: string | null; cantidadFaltante: number | null; resuelta: boolean; creadoEn: Date }[];
  /** Excepciones de crédito que alguien ya autorizó para este pedido. */
  excepcionesAutorizadas: string[];
  /**
   * Solo para el personal: el preventista al que se le acredita el pedido (el que tenía el comercio al hacerlo). La comisión
   * la ven él mismo y quien ve los reportes (donde ya figura); el resto del personal ve solo el nombre.
   */
  preventista?: { id: number; nombre: string; comision?: ComisionDelPedido | null } | null;
  /** Solo para el personal. */
  credito?: { saldo: string; vencido: string; limite: string | null; comprometido: string };
  /** ¿El usuario que consulta puede cancelarlo en su estado actual? */
  puedeCancelar: boolean;
}

export type Disponibilidad = 'disponible' | 'ultimas' | 'sin_stock';

export interface LineaParaRepetir {
  productoId: number;
  nombre: string;
  codigo: string | null;
  imagenUrl: string | null;
  unidadVenta: string;
  unidadesPorBulto: number;
  /** Cantidad que se pidió la vez anterior. */
  cantidad: number;
  /** Precio ACTUAL con IVA (puede ser distinto del de aquella vez). */
  precio: string;
  alicuotaIva: number;
  disponibilidad: Disponibilidad;
}

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;
const restoDe = (error: unknown): string => (error as { constraint?: string }).constraint ?? '';

/** Comercio sobre el que opera el usuario: el suyo si es un comercio; si no, el que indique. */
function comercioDelActor(actor: UsuarioAutenticado, solicitado?: number): number | undefined {
  if (actor.rol === 'comercio') {
    if (!actor.comercioId) throw prohibido();
    return actor.comercioId;
  }
  return solicitado;
}

export class ServicioPedidos {
  constructor(
    private readonly pool: Pool,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  /**
   * Crea un pedido (estado "pendiente") con los precios VIGENTES, que quedan guardados en cada línea.
   * Si llega una clave de idempotencia ya usada, devuelve el pedido existente en lugar de crear otro.
   */
  async crear(actor: UsuarioAutenticado, datos: DatosCrearPedido, ip: string | null): Promise<{ pedido: PedidoDetalle; creado: boolean }> {
    const comercioId = comercioDelActor(actor, datos.comercioId);
    if (!comercioId) throw datosInvalidos('Indicá a qué comercio pertenece el pedido', [{ campo: 'comercioId', mensaje: 'El comercio es obligatorio' }]);

    const { rows: filasComercio } = await this.pool.query<{ activo: boolean; zona_id: number | null; preventista_id: number | null }>(
      'SELECT activo, zona_id, preventista_id FROM comercios WHERE id = $1 AND distribuidora_id = $2',
      [comercioId, actor.distribuidoraId],
    );
    const comercio = filasComercio[0];
    // El preventista solo carga pedidos de los comercios de su cartera; uno ajeno se trata como inexistente.
    const cartera = carteraDe(actor);
    if (!comercio || (cartera !== null && comercio.preventista_id !== cartera)) throw noEncontrado('El comercio');
    if (!comercio.activo) throw new ErrorApp(409, 'COMERCIO_INACTIVO', 'El comercio está dado de baja y no puede hacer pedidos');

    if (datos.claveIdempotencia) {
      const existente = await this.buscarPorClave(actor.distribuidoraId, comercioId, datos.claveIdempotencia);
      if (existente) return { pedido: await this.obtener(actor, existente), creado: false };
    }

    // Si un mismo producto viene dos veces, se suman las cantidades.
    const porProducto = new Map<number, { cantidad: number; precioEsperado: string | undefined }>();
    for (const l of datos.lineas) {
      const previo = porProducto.get(l.productoId);
      const cantidad = (previo?.cantidad ?? 0) + l.cantidad;
      if (cantidad > MAX_CANTIDAD) throw datosInvalidos(`La cantidad máxima por producto es ${MAX_CANTIDAD}`);
      porProducto.set(l.productoId, { cantidad, precioEsperado: previo?.precioEsperado ?? l.precioEsperado });
    }

    const ids = [...porProducto.keys()];
    const { rows: productos } = await this.pool.query<{ id: number; nombre: string; precio: string; alicuota_iva: string; activo: boolean }>(
      // El precio es el que rige hoy: el de oferta, si el producto está en oferta.
      `SELECT p.id, p.nombre, ${precioVigenteSql('p')} AS precio, p.alicuota_iva, p.activo FROM productos p WHERE p.id = ANY($1::int[]) AND p.distribuidora_id = $2`,
      [ids, actor.distribuidoraId],
    );
    const porId = new Map(productos.map((p) => [p.id, p]));

    const noDisponibles = ids
      .filter((id) => !porId.get(id)?.activo)
      .map((id) => ({ productoId: id, nombre: porId.get(id)?.nombre ?? null, motivo: porId.has(id) ? 'inactivo' : 'inexistente' }));
    if (noDisponibles.length > 0) {
      throw new ErrorApp(409, 'PRODUCTOS_NO_DISPONIBLES', 'Algunos productos ya no están disponibles en el catálogo', noDisponibles);
    }

    const cambios = ids
      .filter((id) => {
        const esperado = porProducto.get(id)!.precioEsperado;
        return esperado !== undefined && pesosACentavos(esperado) !== pesosACentavos(porId.get(id)!.precio);
      })
      .map((id) => ({
        productoId: id,
        nombre: porId.get(id)!.nombre,
        precioAnterior: centavosAPesos(pesosACentavos(porProducto.get(id)!.precioEsperado!)),
        precioActual: centavosAPesos(pesosACentavos(porId.get(id)!.precio)),
      }));
    if (cambios.length > 0) {
      throw new ErrorApp(409, 'PRECIOS_ACTUALIZADOS', 'Cambiaron los precios de algunos productos. Revisá el total antes de enviar el pedido.', cambios);
    }

    const totales = calcularTotales(ids.map((id) => ({ precioCent: pesosACentavos(porId.get(id)!.precio), cantidad: porProducto.get(id)!.cantidad, alicuotaIva: Number(porId.get(id)!.alicuota_iva) })));

    // Fecha de entrega estimada: el próximo día de reparto de la zona del comercio.
    let fechaEntrega: string | null = null;
    if (comercio.zona_id) {
      const { rows: zona } = await this.pool.query<{ dias_entrega: number[] }>('SELECT dias_entrega FROM zonas WHERE id = $1 AND distribuidora_id = $2', [comercio.zona_id, actor.distribuidoraId]);
      fechaEntrega = proximaFechaDeEntrega((zona[0]?.dias_entrega ?? []).map(Number), hoyArgentina(new Date()));
    }

    let pedidoId: number;
    try {
      pedidoId = await enTransaccion(this.pool, async (c) => {
        const { rows } = await c.query<{ id: number }>(
          `INSERT INTO pedidos (distribuidora_id, comercio_id, usuario_id, estado, fecha_entrega, subtotal_neto, total_iva, total, observaciones, clave_idempotencia, preventista_id)
           VALUES ($1, $2, $3, 'pendiente', $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [actor.distribuidoraId, comercioId, actor.id, fechaEntrega, centavosAPesos(totales.neto), centavosAPesos(totales.iva), centavosAPesos(totales.total), datos.observaciones ?? null, datos.claveIdempotencia ?? null, comercio.preventista_id],
        );
        const id = rows[0]!.id;
        const columnas = { producto: [] as number[], cantidad: [] as number[], precio: [] as string[], alicuota: [] as string[], neto: [] as string[], subNeto: [] as string[], subIva: [] as string[], subtotal: [] as string[] };
        ids.forEach((productoId, i) => {
          const producto = porId.get(productoId)!;
          const linea = totales.lineas[i]!;
          columnas.producto.push(productoId);
          columnas.cantidad.push(porProducto.get(productoId)!.cantidad);
          columnas.precio.push(centavosAPesos(pesosACentavos(producto.precio)));
          columnas.alicuota.push(producto.alicuota_iva);
          columnas.neto.push(linea.precioUnitarioNeto);
          columnas.subNeto.push(centavosAPesos(linea.subtotalNeto));
          columnas.subIva.push(centavosAPesos(linea.subtotalIva));
          columnas.subtotal.push(centavosAPesos(linea.subtotal));
        });
        await c.query(
          `INSERT INTO detalle_pedido (distribuidora_id, pedido_id, producto_id, cantidad, precio_unitario, alicuota_iva, precio_unitario_neto, subtotal_neto, subtotal_iva, subtotal)
           SELECT $1, $2, t.producto, t.cantidad, t.precio, t.alicuota, t.neto, t.sub_neto, t.sub_iva, t.subtotal
           FROM unnest($3::int[], $4::int[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[])
                WITH ORDINALITY AS t(producto, cantidad, precio, alicuota, neto, sub_neto, sub_iva, subtotal, ord)
           ORDER BY t.ord`,
          [actor.distribuidoraId, id, columnas.producto, columnas.cantidad, columnas.precio, columnas.alicuota, columnas.neto, columnas.subNeto, columnas.subIva, columnas.subtotal],
        );
        await c.query(
          `INSERT INTO pedido_estados_historial (distribuidora_id, pedido_id, estado_anterior, estado_nuevo, usuario_id, comentario)
           VALUES ($1, $2, NULL, 'pendiente', $3, 'Pedido enviado')`,
          [actor.distribuidoraId, id, actor.id],
        );
        return id;
      });
    } catch (error) {
      // Dos envíos simultáneos con la misma clave: el segundo choca con el índice único y recibe el mismo pedido.
      if (codigoPg(error) === '23505' && restoDe(error).includes('clave_idempotencia') && datos.claveIdempotencia) {
        const existente = await this.buscarPorClave(actor.distribuidoraId, comercioId, datos.claveIdempotencia);
        if (existente) return { pedido: await this.obtener(actor, existente), creado: false };
      }
      throw error;
    }

    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'pedido.crear',
      entidad: 'pedido',
      entidadId: pedidoId,
      datos: { comercioId, lineas: ids.length, total: centavosAPesos(totales.total) },
      ip,
    });
    const pedido = await this.obtener(actor, pedidoId);
    await this.notificaciones.notificar(avisoPedidoNuevo(actor, pedido, comercio.preventista_id));
    // Si lo cargó alguien de la distribuidora (el preventista en la visita, o el vendedor), el comercio se entera.
    if (actor.rol !== 'comercio') await this.notificaciones.notificar(avisoPedidoCargadoParaElComercio(actor, pedido));
    return { pedido, creado: true };
  }

  async listar(actor: UsuarioAutenticado, f: FiltrosPedidos): Promise<Pagina<PedidoResumen>> {
    const condiciones = ['p.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    const comercioId = comercioDelActor(actor, f.comercioId);
    if (comercioId) agregar((m) => `p.comercio_id = ${m}`, comercioId);
    const cartera = carteraDe(actor);
    if (cartera !== null) agregar((m) => `c.preventista_id = ${m}`, cartera);
    if (f.estado) agregar((m) => `p.estado = ANY(${m}::text[])`, f.estado);
    if (f.zonaId) agregar((m) => `c.zona_id = ${m}`, f.zonaId);
    if (f.entrega) agregar((m) => `p.fecha_entrega = ${m}::date`, f.entrega);
    if (f.desde) agregar((m) => `p.creado_en >= ${m}::timestamptz`, inicioDelDia(f.desde));
    if (f.hasta) agregar((m) => `p.creado_en < ${m}::timestamptz`, inicioDelDiaSiguiente(f.hasta));
    if (f.buscar) {
      const numero = /^#?\d{1,9}$/.test(f.buscar) ? Number(f.buscar.replace('#', '')) : null;
      if (numero !== null) agregar((m) => `p.numero = ${m}`, numero);
      else agregar((m) => `c.nombre ILIKE ${m}`, `%${escaparLike(f.buscar!)}%`);
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);
    // El comercio, sin filtrar por estado, ve primero lo que está en curso y después el resto, de lo más nuevo a lo más viejo.
    const ordenEnCurso = comercioId && !f.estado ? "CASE WHEN p.estado IN ('pendiente', 'revisar', 'confirmado', 'preparado') THEN 0 ELSE 1 END, " : '';

    const { rows } = await this.pool.query(
      `SELECT p.id, p.numero, p.estado, p.fecha_entrega, p.total, p.creado_en, c.id AS comercio_id, c.nombre AS comercio_nombre, c.direccion AS comercio_direccion, c.telefono AS comercio_telefono, z.nombre AS zona_nombre,
              cu.id AS cargado_por_id, cu.nombre AS cargado_por_nombre, (cu.rol = 'comercio') AS cargado_por_comercio,
              (SELECT COALESCE(array_agg(DISTINCT i.motivo), '{}') FROM pedido_incidencias i WHERE i.pedido_id = p.id AND NOT i.resuelta) AS motivos,
              (SELECT COUNT(*) FROM detalle_pedido d WHERE d.pedido_id = p.id) AS lineas, COUNT(*) OVER() AS total_filas,
              p.preventista_id, pv.comision_porcentaje
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id LEFT JOIN usuarios cu ON cu.id = p.usuario_id
            LEFT JOIN usuarios pv ON pv.id = p.preventista_id
       WHERE ${condiciones.join(' AND ')}
       ORDER BY ${ordenEnCurso}p.creado_en DESC, p.id DESC
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    const datos: PedidoResumen[] = rows.map((r) => ({
      id: r.id,
      numero: r.numero,
      estado: r.estado,
      fechaEntrega: r.fecha_entrega,
      total: r.total,
      cantidadLineas: Number(r.lineas),
      creadoEn: r.creado_en,
      comercio: { id: r.comercio_id, nombre: r.comercio_nombre, zona: r.zona_nombre, direccion: r.comercio_direccion, telefono: r.comercio_telefono },
      motivos: r.motivos,
      cargadoPor: r.cargado_por_id ? { id: r.cargado_por_id, nombre: r.cargado_por_nombre, esComercio: r.cargado_por_comercio } : null,
      // Al preventista, la comisión de cada pedido que se le acredita a él (no la de un preventista anterior del comercio).
      ...(cartera !== null ? { miComision: r.preventista_id === actor.id ? comisionDelPedido(r.total, r.comision_porcentaje, r.estado) : null } : {}),
    }));
    return armarPagina(datos, rows[0] ? Number(rows[0].total_filas) : 0, f.pagina, f.limite);
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<PedidoDetalle> {
    const comercioId = comercioDelActor(actor);
    const cartera = carteraDe(actor);
    const { rows } = await this.pool.query(
      `SELECT p.id, p.numero, p.estado, p.fecha_entrega, p.total, p.subtotal_neto, p.total_iva, p.observaciones, p.creado_en, p.excepciones_autorizadas,
              c.id AS comercio_id, c.nombre AS comercio_nombre, c.direccion AS comercio_direccion, c.telefono AS comercio_telefono, z.nombre AS zona_nombre, u.nombre AS creado_por, u.id AS cargado_por_id, (u.rol = 'comercio') AS cargado_por_comercio,
              pv.id AS preventista_id, pv.nombre AS preventista_nombre, pv.comision_porcentaje
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id LEFT JOIN usuarios u ON u.id = p.usuario_id
            LEFT JOIN usuarios pv ON pv.id = p.preventista_id
       WHERE p.id = $1 AND p.distribuidora_id = $2 ${comercioId ? 'AND p.comercio_id = $3' : cartera !== null ? 'AND c.preventista_id = $3' : ''}`,
      comercioId ? [id, actor.distribuidoraId, comercioId] : cartera !== null ? [id, actor.distribuidoraId, cartera] : [id, actor.distribuidoraId],
    );
    const p = rows[0];
    // Un pedido de otro comercio u otra distribuidora se trata como inexistente.
    if (!p) throw noEncontrado('El pedido');

    const { rows: lineas } = await this.pool.query(
      `SELECT d.id, d.cantidad, d.precio_unitario, d.alicuota_iva, d.subtotal, pr.id AS producto_id, pr.nombre, pr.codigo,
              pr.unidad_venta, pr.unidades_por_bulto, pr.imagen_url,
              ${precioVigenteSql('pr')} AS precio_actual, (pr.stock - pr.stock_reservado) AS stock_disponible
       FROM detalle_pedido d JOIN productos pr ON pr.id = d.producto_id WHERE d.pedido_id = $1 ORDER BY d.id`,
      [id],
    );
    const { rows: historial } = await this.pool.query(
      `SELECT h.estado_nuevo, h.creado_en, h.comentario, u.nombre AS usuario FROM pedido_estados_historial h
       LEFT JOIN usuarios u ON u.id = h.usuario_id WHERE h.pedido_id = $1 ORDER BY h.creado_en, h.id`,
      [id],
    );
    const { rows: incidencias } = await this.pool.query('SELECT id, detalle_pedido_id, motivo, detalle, cantidad_faltante, resuelta, creado_en FROM pedido_incidencias WHERE pedido_id = $1 ORDER BY id', [id]);

    const esPersonal = !comercioId;
    const credito = esPersonal ? await consultarCredito(this.pool, p.comercio_id, id) : null;
    const veComision = p.preventista_id !== null && (p.preventista_id === actor.id || tienePermiso(actor.rol, 'reportes:ver'));
    const preventista = !esPersonal
      ? {}
      : {
          preventista: p.preventista_id === null
            ? null
            : { id: p.preventista_id, nombre: p.preventista_nombre, ...(veComision ? { comision: comisionDelPedido(p.total, p.comision_porcentaje, p.estado) } : {}) },
        };
    return {
      id: p.id,
      numero: p.numero,
      estado: p.estado,
      fechaEntrega: p.fecha_entrega,
      total: p.total,
      cantidadLineas: lineas.length,
      creadoEn: p.creado_en,
      comercio: { id: p.comercio_id, nombre: p.comercio_nombre, zona: p.zona_nombre, direccion: p.comercio_direccion, telefono: p.comercio_telefono },
      motivos: [...new Set(incidencias.filter((i) => !i.resuelta).map((i) => i.motivo as string))],
      observaciones: p.observaciones,
      excepcionesAutorizadas: p.excepciones_autorizadas,
      creadoPor: p.creado_por,
      cargadoPor: p.cargado_por_id ? { id: p.cargado_por_id, nombre: p.creado_por, esComercio: p.cargado_por_comercio } : null,
      subtotalNeto: p.subtotal_neto,
      totalIva: p.total_iva,
      lineas: lineas.map((l) => ({
        id: l.id,
        producto: { id: l.producto_id, nombre: l.nombre, codigo: l.codigo, unidadVenta: l.unidad_venta, unidadesPorBulto: l.unidades_por_bulto, imagenUrl: l.imagen_url },
        cantidad: l.cantidad,
        precioUnitario: l.precio_unitario,
        alicuotaIva: Number(l.alicuota_iva),
        subtotal: l.subtotal,
        ...(esPersonal ? { stockDisponible: l.stock_disponible as number, precioActual: l.precio_actual as string } : {}),
      })),
      ...preventista,
      historial: historial.map((h) => ({ estado: h.estado_nuevo, fecha: h.creado_en, usuarioNombre: h.usuario, comentario: h.comentario })),
      incidencias: incidencias.map((i) => ({ id: i.id, lineaId: i.detalle_pedido_id, motivo: i.motivo, detalle: i.detalle, cantidadFaltante: i.cantidad_faltante, resuelta: i.resuelta, creadoEn: i.creado_en })),
      ...(credito
        ? {
            credito: {
              saldo: centavosAPesos(credito.saldo),
              vencido: centavosAPesos(credito.vencido),
              limite: credito.limite === null ? null : centavosAPesos(credito.limite),
              comprometido: centavosAPesos(credito.comprometido),
            },
          }
        : {}),
      puedeCancelar: tienePermiso(actor.rol, actor.rol === 'comercio' || actor.rol === 'preventista' ? 'pedidos:crear' : 'pedidos:gestionar') && puedeCancelar(actor.rol, p.estado),
    };
  }

  /**
   * Cancela un pedido. El comercio lo hace con su propio motivo (opcional); el personal elige un motivo de la lista y/o
   * escribe un mensaje, y si no pone nada se usa uno por defecto. La razón queda en el historial y le llega al comercio
   * como notificación (y email) cuando cancela la distribuidora, o al personal cuando cancela el comercio.
   */
  async cancelar(actor: UsuarioAutenticado, id: number, datos: { motivo: string | null; codigo: CodigoCancelacion | null }, ip: string | null): Promise<PedidoDetalle> {
    const etiqueta = datos.codigo ? MOTIVOS_CANCELACION[datos.codigo] : null;
    // Lo que lee el comercio: su mensaje propio, o el texto estándar del motivo, o uno por defecto.
    const motivo = datos.motivo ?? etiqueta ?? (actor.rol === 'comercio' ? null : MOTIVOS_CANCELACION.otro);
    const comentario = datos.codigo && datos.motivo ? `${(etiqueta ?? '').replace(/\.$/, '')}: ${datos.motivo}` : (motivo ?? 'Cancelado por el comercio');
    const comercioId = comercioDelActor(actor);
    const cartera = carteraDe(actor);
    await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ estado: EstadoPedido }>(
        `SELECT estado FROM pedidos WHERE id = $1 AND distribuidora_id = $2 ${comercioId ? 'AND comercio_id = $3' : ''}
         ${cartera !== null ? 'AND comercio_id IN (SELECT id FROM comercios WHERE preventista_id = $3)' : ''} FOR UPDATE`,
        comercioId ? [id, actor.distribuidoraId, comercioId] : cartera !== null ? [id, actor.distribuidoraId, cartera] : [id, actor.distribuidoraId],
      );
      const pedido = rows[0];
      if (!pedido) throw noEncontrado('El pedido');
      if (!puedeCancelar(actor.rol, pedido.estado)) {
        throw conflicto(
          pedido.estado === 'cancelado'
            ? 'El pedido ya estaba cancelado'
            : pedido.estado === 'entregado'
              ? 'El pedido ya fue entregado y no se puede cancelar'
              : 'El pedido ya fue confirmado y no se puede cancelar desde acá. Comunicate con la distribuidora.',
          'TRANSICION_NO_PERMITIDA',
        );
      }
      if (ESTADOS_CON_RESERVA.includes(pedido.estado)) await liberarReserva(c, id);
      await cambiarEstado(c, actor, id, pedido.estado, 'cancelado', comentario.slice(0, 500));
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'pedido.cancelar', entidad: 'pedido', entidadId: id, datos: { motivo, codigo: datos.codigo }, ip });
    const pedido = await this.obtener(actor, id);
    await this.notificaciones.notificar(avisoPedidoCancelado(actor, pedido, motivo));
    return pedido;
  }

  /**
   * Líneas de un pedido anterior listas para volver a pedir, con el precio y la disponibilidad ACTUALES.
   * Sin `pedidoId` toma el último pedido que no fue cancelado. Los productos dados de baja se informan aparte.
   */
  /**
   * Las líneas de un pedido anterior (o del último) con los precios de hoy, para volver a pedirlas. Lo usa el comercio con
   * sus pedidos y el preventista (o el vendedor) con el último pedido de un comercio, al tomarle el pedido.
   */
  async paraRepetir(actor: UsuarioAutenticado, pedidoId?: number, comercioSolicitado?: number): Promise<{ pedido: { id: number; numero: number; creadoEn: Date } | null; lineas: LineaParaRepetir[]; omitidos: string[] }> {
    const comercioId = comercioDelActor(actor, comercioSolicitado);
    if (!comercioId) throw prohibido('Indicá el comercio cuyo pedido querés repetir');
    // El preventista solo con los comercios de su cartera; uno ajeno se trata como inexistente.
    const cartera = carteraDe(actor);
    if (cartera !== null) {
      const { rows } = await this.pool.query('SELECT 1 FROM comercios WHERE id = $1 AND distribuidora_id = $2 AND preventista_id = $3', [comercioId, actor.distribuidoraId, cartera]);
      if (!rows[0]) throw noEncontrado('El comercio');
    }
    const { rows: pedidos } = pedidoId
      ? await this.pool.query('SELECT id, numero, creado_en FROM pedidos WHERE id = $1 AND comercio_id = $2 AND distribuidora_id = $3', [pedidoId, comercioId, actor.distribuidoraId])
      : await this.pool.query("SELECT id, numero, creado_en FROM pedidos WHERE comercio_id = $1 AND distribuidora_id = $2 AND estado <> 'cancelado' ORDER BY creado_en DESC, id DESC LIMIT 1", [comercioId, actor.distribuidoraId]);
    const pedido = pedidos[0];
    if (!pedido) {
      if (pedidoId) throw noEncontrado('El pedido');
      return { pedido: null, lineas: [], omitidos: [] };
    }
    const { rows } = await this.pool.query(
      `SELECT d.cantidad, p.id, p.nombre, p.codigo, p.imagen_url, p.unidad_venta, p.unidades_por_bulto, ${precioVigenteSql('p')} AS precio, p.alicuota_iva,
              p.activo, p.stock, p.stock_reservado, p.stock_minimo
       FROM detalle_pedido d JOIN productos p ON p.id = d.producto_id WHERE d.pedido_id = $1 ORDER BY d.id`,
      [pedido.id],
    );
    const lineas: LineaParaRepetir[] = [];
    const omitidos: string[] = [];
    for (const r of rows) {
      if (!r.activo) {
        omitidos.push(r.nombre);
        continue;
      }
      const disponible = r.stock - r.stock_reservado;
      lineas.push({
        productoId: r.id,
        nombre: r.nombre,
        codigo: r.codigo,
        imagenUrl: r.imagen_url,
        unidadVenta: r.unidad_venta,
        unidadesPorBulto: r.unidades_por_bulto,
        cantidad: r.cantidad,
        precio: r.precio,
        alicuotaIva: Number(r.alicuota_iva),
        disponibilidad: disponible <= 0 ? 'sin_stock' : disponible <= r.stock_minimo ? 'ultimas' : 'disponible',
      });
    }
    return { pedido: { id: pedido.id, numero: pedido.numero, creadoEn: pedido.creado_en }, lineas, omitidos };
  }

  private async buscarPorClave(distribuidoraId: number, comercioId: number, clave: string): Promise<number | null> {
    const { rows } = await this.pool.query<{ id: number }>(
      'SELECT id FROM pedidos WHERE distribuidora_id = $1 AND comercio_id = $2 AND clave_idempotencia = $3',
      [distribuidoraId, comercioId, clave],
    );
    return rows[0]?.id ?? null;
  }
}
