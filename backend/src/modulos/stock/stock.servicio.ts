import type { Cliente, Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { DIAS_DE_HISTORIAL, DIAS_DE_ROTACION, calcularReposicion, clasificarRotacion, type Rotacion } from '../../dominio/reposicion.js';
import { conflicto, noEncontrado } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { armarPagina, escaparLike, inicioDelDia, inicioDelDiaSiguiente, type Pagina } from '../../utilidades/esquemas.js';
import { notificadorNulo, type NuevaNotificacion, type Notificador } from '../../servicios/notificaciones.js';
import type { DatosLoteMovimientos, DatosMovimiento, FiltrosExistencias, FiltrosMovimientos } from './stock.esquemas.js';

export type TipoMovimiento = 'ingreso' | 'egreso_pedido' | 'ajuste' | 'devolucion';

export interface ResultadoMovimiento {
  movimientoId: number;
  productoId: number;
  stockAnterior: number;
  stockNuevo: number;
  /** El stock quedó en o por debajo del mínimo (genera una alerta). */
  bajoMinimo: boolean;
  /** Recién ahora llegó al mínimo (antes estaba por encima): es el momento de avisar. */
  cruzoMinimo: boolean;
  producto: { nombre: string; stockMinimo: number };
}

/**
 * Registra un cambio de stock: bloquea la fila del producto, valida que el resultado sea posible, agrega
 * el movimiento y actualiza el stock, todo dentro de la transacción del cliente recibido. Es la ÚNICA
 * forma de modificar el stock (también la usará el módulo de pedidos). El producto se bloquea con
 * `FOR UPDATE`, así dos operaciones simultáneas sobre el mismo producto se ejecutan una detrás de la otra
 * y nunca se pierde ni se inventa stock.
 */
export async function registrarMovimiento(
  c: Cliente,
  datos: {
    distribuidoraId: number;
    productoId: number;
    tipo: TipoMovimiento;
    /** Positivo suma, negativo resta. */
    cantidad: number;
    usuarioId: number | null;
    motivo?: string | null;
    pedidoId?: number | null;
    /** Unidades de la reserva que este movimiento consume (al entregar un pedido el stock baja y la reserva también). */
    consumirReserva?: number;
  },
): Promise<ResultadoMovimiento> {
  const { rows } = await c.query<{ stock: number; stock_reservado: number; stock_minimo: number; nombre: string }>(
    'SELECT stock, stock_reservado, stock_minimo, nombre FROM productos WHERE id = $1 AND distribuidora_id = $2 FOR UPDATE',
    [datos.productoId, datos.distribuidoraId],
  );
  const producto = rows[0];
  if (!producto) throw noEncontrado('El producto');

  const stockNuevo = producto.stock + datos.cantidad;
  const reservaNueva = producto.stock_reservado - (datos.consumirReserva ?? 0);
  if (reservaNueva < 0) throw conflicto('La reserva de stock es menor que lo que se quiere entregar.', 'STOCK_RESERVADO');
  if (stockNuevo < 0) {
    throw conflicto(`No hay stock suficiente: hay ${producto.stock} y se quieren descontar ${-datos.cantidad}.`, 'STOCK_INSUFICIENTE');
  }
  if (stockNuevo < reservaNueva) {
    throw conflicto(
      `El stock no puede quedar por debajo de lo reservado para pedidos confirmados (${reservaNueva}).`,
      'STOCK_RESERVADO',
    );
  }

  const { rows: movimiento } = await c.query<{ id: number }>(
    `INSERT INTO movimientos_stock (distribuidora_id, producto_id, tipo, cantidad, stock_resultante, pedido_id, usuario_id, motivo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [datos.distribuidoraId, datos.productoId, datos.tipo, datos.cantidad, stockNuevo, datos.pedidoId ?? null, datos.usuarioId, datos.motivo ?? null],
  );
  await c.query('UPDATE productos SET stock = $2, stock_reservado = $3 WHERE id = $1', [datos.productoId, stockNuevo, reservaNueva]);

  return {
    movimientoId: movimiento[0]!.id,
    productoId: datos.productoId,
    stockAnterior: producto.stock,
    stockNuevo,
    bajoMinimo: stockNuevo <= producto.stock_minimo,
    cruzoMinimo: producto.stock > producto.stock_minimo && stockNuevo <= producto.stock_minimo,
    producto: { nombre: producto.nombre, stockMinimo: producto.stock_minimo },
  };
}

/** Aviso para quien gestiona el stock cuando un producto llega a su mínimo. */
export function avisoStockBajo(distribuidoraId: number, r: ResultadoMovimiento): NuevaNotificacion {
  return {
    distribuidoraId,
    tipo: 'stock_bajo',
    titulo: `Stock bajo: ${r.producto.nombre}`,
    mensaje: r.stockNuevo === 0 ? 'Se quedó sin stock.' : `Quedan ${r.stockNuevo} unidades (el mínimo es ${r.producto.stockMinimo}).`,
    link: '/stock',
    destino: { permiso: 'stock:gestionar' },
  };
}

export interface FilaMovimiento {
  id: number;
  fecha: Date;
  tipo: TipoMovimiento;
  cantidad: number;
  stockResultante: number;
  motivo: string | null;
  producto: { id: number; nombre: string; codigo: string | null };
  usuarioNombre: string | null;
  pedidoNumero: number | null;
}

export interface AlertaStock {
  id: number;
  codigo: string | null;
  nombre: string;
  categoriaNombre: string | null;
  stock: number;
  stockReservado: number;
  stockMinimo: number;
  /** El stock se cuenta en la unidad de venta del producto (caja, pack…), no en unidades sueltas. */
  unidadVenta: string;
  unidadesPorBulto: number;
  /** Cuántas unidades faltan para llegar al mínimo (0 si ya está en el mínimo exacto). */
  faltante: number;
  sinStock: boolean;
  /** Unidades de venta que salen por día (promedio de los últimos 30 días). */
  ventaDiaria: number;
  /** Días que alcanza lo disponible al ritmo actual (null si no hubo ventas). */
  diasDeStock: number | null;
  /** Cuánto conviene pedir para cubrir 14 días de venta, en unidades de venta. */
  sugerido: number;
}

/** Un producto con su stock, su ritmo de venta y su rotación (lo que se ve en Stock → Existencias). */
export interface Existencia {
  id: number;
  codigo: string | null;
  nombre: string;
  categoriaId: number | null;
  categoriaNombre: string | null;
  stock: number;
  stockReservado: number;
  /** Lo que se puede vender hoy: stock menos lo reservado por pedidos confirmados. */
  disponible: number;
  stockMinimo: number;
  unidadVenta: string;
  unidadesPorBulto: number;
  sinStock: boolean;
  bajoMinimo: boolean;
  /** Unidades de venta que salen por día (promedio de los últimos 90 días, la misma ventana que la rotación). */
  ventaDiaria: number;
  /** Días que alcanza lo disponible a ese ritmo (null si no hubo ventas); es igual a diasDeCobertura. */
  diasDeStock: number | null;
  /** Unidades vendidas en los últimos 90 días. */
  vendido90: number;
  rotacion: Rotacion;
  /** Días que alcanza lo disponible al ritmo de los últimos 90 días (null si no hubo ventas). */
  diasDeCobertura: number | null;
  /** Lo que vale el stock a precio de venta, sin IVA. */
  valor: string;
}

export interface ResumenExistencias {
  productos: number;
  /** Valor del stock a precio de venta, sin IVA. */
  valorTotal: string;
  sinStock: number;
  stockBajo: number;
  /** Productos con stock que rotan poco o nada: conviene pedir menos. */
  bajaRotacion: number;
  sinVentas: number;
  /** Cuánto vale (a precio de venta, sin IVA) el stock de los de baja rotación: plata parada. */
  valorBajaRotacion: string;
}

export class ServicioStock {
  constructor(
    private readonly pool: Pool,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  /** Alta manual de un movimiento (ingreso de mercadería, ajuste por inventario o devolución). */
  async registrar(actor: UsuarioAutenticado, datos: DatosMovimiento, ip: string | null): Promise<ResultadoMovimiento> {
    const resultado = await enTransaccion(this.pool, (c) =>
      registrarMovimiento(c, {
        distribuidoraId: actor.distribuidoraId,
        productoId: datos.productoId,
        tipo: datos.tipo,
        cantidad: datos.cantidad,
        usuarioId: actor.id,
        motivo: datos.motivo ?? null,
      }),
    );
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: `stock.${datos.tipo}`,
      entidad: 'producto',
      entidadId: datos.productoId,
      datos: { cantidad: datos.cantidad, stockAnterior: resultado.stockAnterior, stockNuevo: resultado.stockNuevo, motivo: datos.motivo ?? null },
      ip,
    });
    if (resultado.cruzoMinimo) await this.notificaciones.notificar({ ...avisoStockBajo(actor.distribuidoraId, resultado), excluirUsuarioId: actor.id });
    return resultado;
  }

  /**
   * Registra varios productos de una vez, en una sola transacción. Se bloquean en orden de id (así dos lotes
   * simultáneos no se traban entre sí). En un ajuste, un producto cuyo stock ya coincide con lo contado se omite.
   */
  async registrarLote(actor: UsuarioAutenticado, datos: DatosLoteMovimientos, ip: string | null): Promise<{ resultados: ResultadoMovimiento[]; sinCambios: { productoId: number; nombre: string }[] }> {
    const ordenadas = [...datos.lineas].sort((a, b) => a.productoId - b.productoId);
    const { resultados, sinCambios } = await enTransaccion(this.pool, async (c) => {
      const hechos: ResultadoMovimiento[] = [];
      const omitidos: { productoId: number; nombre: string }[] = [];
      for (const linea of ordenadas) {
        let cantidad = linea.cantidad ?? 0;
        if (datos.tipo === 'ajuste' && linea.stockContado !== undefined) {
          const { rows } = await c.query<{ stock: number; nombre: string }>('SELECT stock, nombre FROM productos WHERE id = $1 AND distribuidora_id = $2 FOR UPDATE', [linea.productoId, actor.distribuidoraId]);
          if (!rows[0]) throw noEncontrado('El producto');
          cantidad = (linea.stockContado ?? 0) - rows[0].stock;
          if (cantidad === 0) {
            omitidos.push({ productoId: linea.productoId, nombre: rows[0].nombre });
            continue;
          }
        }
        hechos.push(
          await registrarMovimiento(c, { distribuidoraId: actor.distribuidoraId, productoId: linea.productoId, tipo: datos.tipo, cantidad, usuarioId: actor.id, motivo: datos.motivo ?? null }),
        );
      }
      return { resultados: hechos, sinCambios: omitidos };
    });
    if (resultados.length === 0) throw conflicto('Ningún producto cambia: el stock contado coincide con el que ya figura en el sistema.', 'SIN_CAMBIOS');
    for (const r of resultados) {
      await registrarAuditoria(this.pool, {
        distribuidoraId: actor.distribuidoraId,
        usuarioId: actor.id,
        accion: `stock.${datos.tipo}`,
        entidad: 'producto',
        entidadId: r.productoId,
        datos: { cantidad: r.stockNuevo - r.stockAnterior, stockAnterior: r.stockAnterior, stockNuevo: r.stockNuevo, motivo: datos.motivo ?? null, lote: resultados.length },
        ip,
      });
      if (r.cruzoMinimo) await this.notificaciones.notificar({ ...avisoStockBajo(actor.distribuidoraId, r), excluirUsuarioId: actor.id });
    }
    // Mismo orden en que se cargaron las líneas.
    const orden = new Map(datos.lineas.map((l, i) => [l.productoId, i]));
    resultados.sort((a, b) => (orden.get(a.productoId) ?? 0) - (orden.get(b.productoId) ?? 0));
    return { resultados, sinCambios };
  }

  async listarMovimientos(actor: UsuarioAutenticado, filtros: FiltrosMovimientos): Promise<Pagina<FilaMovimiento>> {
    const condiciones = ['m.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    if (filtros.productoId) agregar((m) => `m.producto_id = ${m}`, filtros.productoId);
    if (filtros.tipo) agregar((m) => `m.tipo = ${m}`, filtros.tipo);
    if (filtros.desde) agregar((m) => `m.creado_en >= ${m}::timestamptz`, inicioDelDia(filtros.desde));
    if (filtros.hasta) agregar((m) => `m.creado_en < ${m}::timestamptz`, inicioDelDiaSiguiente(filtros.hasta));
    if (filtros.buscar) {
      agregar((m) => `(p.nombre ILIKE ${m} OR p.codigo ILIKE ${m})`, `%${escaparLike(filtros.buscar!)}%`);
    }
    valores.push(filtros.limite, (filtros.pagina - 1) * filtros.limite);

    const { rows } = await this.pool.query(
      `SELECT m.id, m.creado_en, m.tipo, m.cantidad, m.stock_resultante, m.motivo,
              p.id AS producto_id, p.nombre AS producto_nombre, p.codigo AS producto_codigo,
              u.nombre AS usuario_nombre, ped.numero AS pedido_numero, COUNT(*) OVER() AS total
       FROM movimientos_stock m
       JOIN productos p ON p.id = m.producto_id
       LEFT JOIN usuarios u ON u.id = m.usuario_id
       LEFT JOIN pedidos ped ON ped.id = m.pedido_id
       WHERE ${condiciones.join(' AND ')}
       ORDER BY m.creado_en DESC, m.id DESC
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    const datos: FilaMovimiento[] = rows.map((r) => ({
      id: r.id,
      fecha: r.creado_en,
      tipo: r.tipo,
      cantidad: r.cantidad,
      stockResultante: r.stock_resultante,
      motivo: r.motivo,
      producto: { id: r.producto_id, nombre: r.producto_nombre, codigo: r.producto_codigo },
      usuarioNombre: r.usuario_nombre,
      pedidoNumero: r.pedido_numero,
    }));
    return armarPagina(datos, rows[0] ? Number(rows[0].total) : 0, filtros.pagina, filtros.limite);
  }

  /** Productos activos en o por debajo de su stock mínimo, los más urgentes primero. */
  async alertas(actor: UsuarioAutenticado): Promise<{ datos: AlertaStock[]; total: number }> {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.codigo, p.nombre, c.nombre AS categoria_nombre, p.stock, p.stock_reservado, p.stock_minimo, p.unidad_venta, p.unidades_por_bulto
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
       WHERE p.distribuidora_id = $1 AND p.activo AND p.stock <= p.stock_minimo
       ORDER BY (p.stock - p.stock_minimo), p.nombre`,
      [actor.distribuidoraId],
    );
    const { rows: ventas } = await this.pool.query(
      `SELECT producto_id, -SUM(cantidad)::int AS vendido FROM movimientos_stock
       WHERE distribuidora_id = $1 AND tipo = 'egreso_pedido' AND creado_en >= NOW() - make_interval(days => $2::int) GROUP BY producto_id`,
      [actor.distribuidoraId, DIAS_DE_HISTORIAL],
    );
    const vendidoPor = new Map<number, number>(ventas.map((v) => [v.producto_id, v.vendido]));
    const datos: AlertaStock[] = rows.map((r) => ({
      ...calcularReposicion({ stock: r.stock, reservado: r.stock_reservado, minimo: r.stock_minimo, vendidoEnElPeriodo: vendidoPor.get(r.id) ?? 0 }),
      id: r.id,
      codigo: r.codigo,
      nombre: r.nombre,
      categoriaNombre: r.categoria_nombre,
      stock: r.stock,
      stockReservado: r.stock_reservado,
      stockMinimo: r.stock_minimo,
      unidadVenta: r.unidad_venta,
      unidadesPorBulto: r.unidades_por_bulto,
      faltante: Math.max(0, r.stock_minimo - r.stock),
      sinStock: r.stock === 0,
    }));
    return { datos, total: datos.length };
  }

  /**
   * Existencias: todos los productos activos con cuánto hay, a qué ritmo se venden y cuáles rotan poco. El resumen cuenta
   * todo el catálogo (no depende de los filtros); la lista se filtra, ordena y pagina. Las ventas salen de las entregas
   * (movimientos de egreso por pedido), como en las alertas.
   */
  async existencias(actor: UsuarioAutenticado, f: FiltrosExistencias): Promise<Pagina<Existencia> & { resumen: ResumenExistencias }> {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.codigo, p.nombre, p.categoria_id, c.nombre AS categoria_nombre, p.stock, p.stock_reservado, p.stock_minimo, p.unidad_venta, p.unidades_por_bulto,
              p.precio, p.alicuota_iva, GREATEST(0, (CURRENT_DATE - p.creado_en::date))::int AS dias_desde_el_alta
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
       WHERE p.distribuidora_id = $1 AND p.activo`,
      [actor.distribuidoraId],
    );
    const { rows: ventas } = await this.pool.query(
      `SELECT producto_id, -SUM(cantidad)::int AS v90
       FROM movimientos_stock
       WHERE distribuidora_id = $1 AND tipo = 'egreso_pedido' AND creado_en >= NOW() - make_interval(days => $2::int)
       GROUP BY producto_id`,
      [actor.distribuidoraId, DIAS_DE_ROTACION],
    );
    const vendidoPor = new Map<number, { v90: number }>(ventas.map((v) => [v.producto_id, { v90: v.v90 }]));

    const todas: (Existencia & { valorCent: number })[] = rows.map((r) => {
      const v = vendidoPor.get(r.id) ?? { v90: 0 };
      const disponible = Math.max(0, r.stock - r.stock_reservado);
      // En Existencias todo se mide con la misma ventana que la rotación (90 días): lo que vendió, cuánto alcanza y si rota
      // poco. (Las alertas de reposición usan 30 días, que reaccionan más rápido.) Mezclar ventanas confundía: un producto
      // sin ventas en 30 días mostraba «—» pero se marcaba de baja rotación por lo vendido en 90.
      const { rotacion, diasDeCobertura } = clasificarRotacion({ disponible, vendidoEnLaVentana: v.v90, diasDesdeElAlta: r.dias_desde_el_alta });
      // Precio por unidad de venta con IVA incluido: el valor del stock se cuenta sin IVA.
      const netoCent = Math.round((pesosACentavos(r.precio) * 100) / (100 + Number(r.alicuota_iva)));
      const valorCent = netoCent * r.stock;
      return {
        id: r.id,
        codigo: r.codigo,
        nombre: r.nombre,
        categoriaId: r.categoria_id,
        categoriaNombre: r.categoria_nombre,
        stock: r.stock,
        stockReservado: r.stock_reservado,
        disponible,
        stockMinimo: r.stock_minimo,
        unidadVenta: r.unidad_venta,
        unidadesPorBulto: r.unidades_por_bulto,
        sinStock: r.stock === 0,
        bajoMinimo: r.stock <= r.stock_minimo,
        ventaDiaria: Math.round((Math.max(0, v.v90) / DIAS_DE_ROTACION) * 100) / 100,
        diasDeStock: diasDeCobertura,
        vendido90: v.v90,
        rotacion,
        diasDeCobertura,
        valor: centavosAPesos(valorCent),
        valorCent,
      };
    });

    // Conviene pedir menos: hay stock y se vende poco o nada.
    const parada = (e: Existencia): boolean => e.stock > 0 && (e.rotacion === 'baja' || e.rotacion === 'sin_ventas');
    const suma = (lista: { valorCent: number }[]): number => lista.reduce((t, e) => t + e.valorCent, 0);
    const resumen: ResumenExistencias = {
      productos: todas.length,
      valorTotal: centavosAPesos(suma(todas)),
      sinStock: todas.filter((e) => e.sinStock).length,
      stockBajo: todas.filter((e) => e.bajoMinimo && !e.sinStock).length,
      bajaRotacion: todas.filter(parada).length,
      sinVentas: todas.filter((e) => e.stock > 0 && e.rotacion === 'sin_ventas').length,
      valorBajaRotacion: centavosAPesos(suma(todas.filter(parada))),
    };

    const texto = f.buscar?.toLowerCase();
    let lista = todas.filter((e) => {
      if (f.categoriaId && e.categoriaId !== f.categoriaId) return false;
      if (texto && !e.nombre.toLowerCase().includes(texto) && !(e.codigo ?? '').toLowerCase().includes(texto)) return false;
      if (f.estado === 'sin_stock') return e.sinStock;
      if (f.estado === 'stock_bajo') return e.bajoMinimo && !e.sinStock;
      if (f.estado === 'baja_rotacion') return parada(e);
      if (f.estado === 'sin_ventas') return e.stock > 0 && e.rotacion === 'sin_ventas';
      return true;
    });
    const porNombre = (a: Existencia, b: Existencia): number => a.nombre.localeCompare(b.nombre, 'es') || a.id - b.id;
    if (f.orden === 'stock') lista = lista.sort((a, b) => b.stock - a.stock || porNombre(a, b));
    else if (f.orden === 'valor') lista = lista.sort((a, b) => b.valorCent - a.valorCent || porNombre(a, b));
    // Rotación: primero lo que menos se mueve (sin ventas), después lo que tiene más días de cobertura.
    else if (f.orden === 'rotacion') lista = lista.sort((a, b) => (b.diasDeCobertura ?? Infinity) - (a.diasDeCobertura ?? Infinity) || b.stock - a.stock || porNombre(a, b));
    else lista = lista.sort(porNombre);

    const desde = (f.pagina - 1) * f.limite;
    const datos = lista.slice(desde, desde + f.limite).map(({ valorCent: _omitido, ...e }) => e);
    return { ...armarPagina(datos, lista.length, f.pagina, f.limite), resumen };
  }
}
