import { diferenciaDias, hoyArgentina, limitesDelMes, sumarDias } from '../../dominio/fechas.js';
import type { Pool } from '../../db/pool.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { FiltrosReporte, NombreReporte } from './reportes.esquemas.js';

export interface Columna {
  clave: string;
  titulo: string;
  tipo: 'texto' | 'entero' | 'moneda' | 'porcentaje';
}

/** Resultado de un reporte: la misma estructura sirve para la pantalla y para exportar a CSV. */
export interface Tabla {
  nombre: NombreReporte;
  titulo: string;
  desde: string;
  hasta: string;
  columnas: Columna[];
  filas: Record<string, string | number | null>[];
  totales: Record<string, string | number | null> | null;
}

export interface ResumenVentas {
  mes: { desde: string; hasta: string };
  ventasMes: string;
  /** Lo vendido en el mes anterior HASTA el mismo día del mes (para comparar períodos iguales). */
  ventasMesAnterior: string;
  /** Día del mes hasta el que se compara (hoy). */
  diaDelMes: number;
  /** Variación porcentual contra el mismo período del mes anterior (null si no tuvo ventas). */
  variacionPct: number | null;
  pedidosMes: number;
  ticketPromedio: string;
  /** Los 12 meses del año actual (los que no tuvieron ventas, en 0). */
  ventasPorMes: { mes: string; total: string }[];
  porZona: { zona: string; total: string; porcentaje: number }[];
  topProductos: { nombre: string; unidades: number; importe: string }[];
  pedidosPorConfirmar: { pendiente: number; revisar: number };
}

const ZONA_HORARIA = 'America/Argentina/Buenos_Aires';

/**
 * Una "venta" es un pedido ENTREGADO, y cuenta el día en que se entregó (el débito en la cuenta corriente): los
 * pedidos pendientes, cancelados o sin entregar no suman. Todas las consultas parten de este conjunto.
 */
export const VENTAS = `
  SELECT m.pedido_id, (m.creado_en AT TIME ZONE '${ZONA_HORARIA}')::date AS fecha, m.comercio_id, m.importe
  FROM movimientos_cuenta m
  WHERE m.distribuidora_id = $1 AND m.origen = 'pedido'`;

const num = (v: unknown): number => Number(v ?? 0);
const dinero = (v: unknown): string => num(v).toFixed(2);

export class ServicioReportes {
  constructor(private readonly pool: Pool) {}

  /** Período por defecto: lo que va del mes. */
  private periodo(f: Pick<FiltrosReporte, 'desde' | 'hasta'>): { desde: string; hasta: string } {
    const hoy = hoyArgentina(new Date());
    return { desde: f.desde ?? limitesDelMes(hoy).desde, hasta: f.hasta ?? hoy };
  }

  async resumen(actor: UsuarioAutenticado): Promise<ResumenVentas> {
    const hoy = hoyArgentina(new Date());
    const mes = limitesDelMes(hoy);
    const anterior = limitesDelMes(hoy, -1);
    const anio = hoy.slice(0, 4);
    const diaDelMes = Number(hoy.slice(8, 10));
    // Se compara con el mismo tramo del mes anterior (por ejemplo, del 1 al 5): un mes a medias contra uno completo daría una baja falsa.
    const anteriorHasta = sumarDias(anterior.desde, Math.min(diaDelMes, diferenciaDias(anterior.desde, mes.desde)));
    const d = actor.distribuidoraId;

    const { rows: totales } = await this.pool.query(
      `WITH v AS (${VENTAS})
       SELECT COALESCE(SUM(importe) FILTER (WHERE fecha >= $2::date AND fecha < $3::date), 0) AS mes,
              COUNT(*) FILTER (WHERE fecha >= $2::date AND fecha < $3::date) AS pedidos_mes,
              COALESCE(SUM(importe) FILTER (WHERE fecha >= $4::date AND fecha < $5::date), 0) AS anterior
       FROM v`,
      [d, mes.desde, mes.hasta, anterior.desde, anteriorHasta],
    );
    const { rows: meses } = await this.pool.query(
      `WITH v AS (${VENTAS}) SELECT to_char(fecha, 'YYYY-MM') AS mes, SUM(importe) AS total FROM v WHERE fecha >= $2::date AND fecha < $3::date GROUP BY 1`,
      [d, `${anio}-01-01`, `${Number(anio) + 1}-01-01`],
    );
    const porMes = new Map(meses.map((m) => [m.mes as string, m.total]));
    const { rows: zonas } = await this.pool.query(
      `WITH v AS (${VENTAS})
       SELECT COALESCE(z.nombre, 'Sin zona') AS zona, SUM(v.importe) AS total
       FROM v JOIN comercios c ON c.id = v.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id
       WHERE v.fecha >= $2::date AND v.fecha < $3::date GROUP BY 1 ORDER BY total DESC LIMIT 5`,
      [d, mes.desde, mes.hasta],
    );
    const { rows: productos } = await this.pool.query(
      `WITH v AS (${VENTAS})
       SELECT p.nombre, SUM(l.cantidad) AS unidades, SUM(l.subtotal) AS importe
       FROM v JOIN detalle_pedido l ON l.pedido_id = v.pedido_id JOIN productos p ON p.id = l.producto_id
       WHERE v.fecha >= $2::date AND v.fecha < $3::date GROUP BY p.id ORDER BY importe DESC LIMIT 5`,
      [d, mes.desde, mes.hasta],
    );
    const { rows: estados } = await this.pool.query("SELECT estado, COUNT(*) AS n FROM pedidos WHERE distribuidora_id = $1 AND estado IN ('pendiente', 'revisar') GROUP BY estado", [d]);

    const ventasMes = num(totales[0].mes);
    const ventasAnterior = num(totales[0].anterior);
    const totalZonas = zonas.reduce((s, z) => s + num(z.total), 0);
    const pedidosMes = num(totales[0].pedidos_mes);
    return {
      mes,
      ventasMes: dinero(ventasMes),
      ventasMesAnterior: dinero(ventasAnterior),
      diaDelMes,
      variacionPct: ventasAnterior > 0 ? Math.round(((ventasMes - ventasAnterior) / ventasAnterior) * 1000) / 10 : null,
      pedidosMes,
      ticketPromedio: dinero(pedidosMes > 0 ? ventasMes / pedidosMes : 0),
      ventasPorMes: Array.from({ length: 12 }, (_, i) => {
        const clave = `${anio}-${String(i + 1).padStart(2, '0')}`;
        return { mes: clave, total: dinero(porMes.get(clave)) };
      }),
      porZona: zonas.map((z) => ({ zona: z.zona, total: dinero(z.total), porcentaje: totalZonas > 0 ? Math.round((num(z.total) / totalZonas) * 1000) / 10 : 0 })),
      topProductos: productos.map((p) => ({ nombre: p.nombre, unidades: num(p.unidades), importe: dinero(p.importe) })),
      pedidosPorConfirmar: { pendiente: num(estados.find((e) => e.estado === 'pendiente')?.n), revisar: num(estados.find((e) => e.estado === 'revisar')?.n) },
    };
  }

  async generar(actor: UsuarioAutenticado, nombre: NombreReporte, f: FiltrosReporte): Promise<Tabla> {
    const { desde, hasta } = this.periodo(f);
    const parametros = [actor.distribuidoraId, desde, hasta];
    const rango = 'v.fecha >= $2::date AND v.fecha <= $3::date';
    const base = { nombre, desde, hasta };

    switch (nombre) {
      case 'ventas': {
        const unidad = f.agrupar === 'mes' ? 'month' : f.agrupar === 'semana' ? 'week' : 'day';
        const { rows } = await this.pool.query(
          `WITH v AS (${VENTAS}) SELECT to_char(date_trunc('${unidad}', v.fecha), 'YYYY-MM-DD') AS periodo, COUNT(*) AS pedidos, SUM(v.importe) AS total
           FROM v WHERE ${rango} GROUP BY 1 ORDER BY 1`,
          parametros,
        );
        const total = rows.reduce((s, r) => s + num(r.total), 0);
        const pedidos = rows.reduce((s, r) => s + num(r.pedidos), 0);
        return {
          ...base,
          titulo: `Ventas por ${f.agrupar === 'mes' ? 'mes' : f.agrupar === 'semana' ? 'semana' : 'día'}`,
          columnas: [{ clave: 'periodo', titulo: f.agrupar === 'semana' ? 'Semana desde' : f.agrupar === 'mes' ? 'Mes desde' : 'Fecha', tipo: 'texto' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'total', titulo: 'Ventas', tipo: 'moneda' }, { clave: 'ticket', titulo: 'Ticket promedio', tipo: 'moneda' }],
          filas: rows.map((r) => ({ periodo: r.periodo, pedidos: num(r.pedidos), total: dinero(r.total), ticket: dinero(num(r.total) / Math.max(1, num(r.pedidos))) })),
          totales: { pedidos, total: dinero(total), ticket: dinero(total / Math.max(1, pedidos)) },
        };
      }
      case 'productos': {
        const { rows } = await this.pool.query(
          `WITH v AS (${VENTAS})
           SELECT p.codigo, p.nombre, COALESCE(c.nombre, 'Sin categoría') AS categoria, SUM(l.cantidad) AS unidades, COUNT(DISTINCT v.pedido_id) AS pedidos, SUM(l.subtotal) AS importe
           FROM v JOIN detalle_pedido l ON l.pedido_id = v.pedido_id JOIN productos p ON p.id = l.producto_id LEFT JOIN categorias c ON c.id = p.categoria_id
           WHERE ${rango} GROUP BY p.id, c.nombre ORDER BY importe DESC, p.nombre LIMIT $4`,
          [...parametros, f.limite],
        );
        const total = rows.reduce((s, r) => s + num(r.importe), 0);
        return {
          ...base,
          titulo: 'Productos más vendidos',
          columnas: [{ clave: 'codigo', titulo: 'Código', tipo: 'texto' }, { clave: 'nombre', titulo: 'Producto', tipo: 'texto' }, { clave: 'categoria', titulo: 'Categoría', tipo: 'texto' }, { clave: 'unidades', titulo: 'Unidades', tipo: 'entero' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'importe', titulo: 'Importe', tipo: 'moneda' }, { clave: 'porcentaje', titulo: '% del total', tipo: 'porcentaje' }],
          filas: rows.map((r) => ({ codigo: r.codigo, nombre: r.nombre, categoria: r.categoria, unidades: num(r.unidades), pedidos: num(r.pedidos), importe: dinero(r.importe), porcentaje: total > 0 ? Math.round((num(r.importe) / total) * 1000) / 10 : 0 })),
          totales: { unidades: rows.reduce((s, r) => s + num(r.unidades), 0), importe: dinero(total) },
        };
      }
      case 'comercios': {
        const { rows } = await this.pool.query(
          `WITH v AS (${VENTAS})
           SELECT c.nombre, COALESCE(z.nombre, 'Sin zona') AS zona, COUNT(*) AS pedidos, SUM(v.importe) AS total
           FROM v JOIN comercios c ON c.id = v.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id
           WHERE ${rango} GROUP BY c.id, z.nombre ORDER BY total DESC, c.nombre LIMIT $4`,
          [...parametros, f.limite],
        );
        const total = rows.reduce((s, r) => s + num(r.total), 0);
        return {
          ...base,
          titulo: 'Ventas por comercio',
          columnas: [{ clave: 'nombre', titulo: 'Comercio', tipo: 'texto' }, { clave: 'zona', titulo: 'Zona', tipo: 'texto' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'total', titulo: 'Ventas', tipo: 'moneda' }, { clave: 'ticket', titulo: 'Ticket promedio', tipo: 'moneda' }, { clave: 'porcentaje', titulo: '% del total', tipo: 'porcentaje' }],
          filas: rows.map((r) => ({ nombre: r.nombre, zona: r.zona, pedidos: num(r.pedidos), total: dinero(r.total), ticket: dinero(num(r.total) / Math.max(1, num(r.pedidos))), porcentaje: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0 })),
          totales: { pedidos: rows.reduce((s, r) => s + num(r.pedidos), 0), total: dinero(total) },
        };
      }
      case 'zonas': {
        const { rows } = await this.pool.query(
          `WITH v AS (${VENTAS})
           SELECT COALESCE(z.nombre, 'Sin zona') AS zona, COUNT(DISTINCT c.id) AS comercios, COUNT(*) AS pedidos, SUM(v.importe) AS total
           FROM v JOIN comercios c ON c.id = v.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id
           WHERE ${rango} GROUP BY z.nombre ORDER BY total DESC`,
          parametros,
        );
        const total = rows.reduce((s, r) => s + num(r.total), 0);
        return {
          ...base,
          titulo: 'Ventas por zona',
          columnas: [{ clave: 'zona', titulo: 'Zona', tipo: 'texto' }, { clave: 'comercios', titulo: 'Comercios', tipo: 'entero' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'total', titulo: 'Ventas', tipo: 'moneda' }, { clave: 'porcentaje', titulo: '% del total', tipo: 'porcentaje' }],
          filas: rows.map((r) => ({ zona: r.zona, comercios: num(r.comercios), pedidos: num(r.pedidos), total: dinero(r.total), porcentaje: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0 })),
          totales: { pedidos: rows.reduce((s, r) => s + num(r.pedidos), 0), total: dinero(total) },
        };
      }
      case 'perdidas': {
        // "Por qué se pierden ventas": cada problema detectado al confirmar un pedido (stock, crédito, precio, deuda).
        const { rows } = await this.pool.query(
          `SELECT i.motivo, COUNT(*) AS incidencias, COUNT(DISTINCT i.pedido_id) AS pedidos, COALESCE(SUM(i.monto_afectado), 0) AS monto,
                  COUNT(DISTINCT i.pedido_id) FILTER (WHERE p.estado = 'cancelado') AS cancelados
           FROM pedido_incidencias i JOIN pedidos p ON p.id = i.pedido_id
           WHERE i.distribuidora_id = $1 AND (i.creado_en AT TIME ZONE '${ZONA_HORARIA}')::date BETWEEN $2::date AND $3::date
           GROUP BY i.motivo ORDER BY monto DESC`,
          parametros,
        );
        const ETIQUETAS: Record<string, string> = { sin_stock: 'Sin stock suficiente', limite_credito: 'Límite de crédito', precio_desactualizado: 'Precio desactualizado', deuda_vencida: 'Deuda vencida', otro: 'Otro motivo' };
        const total = rows.reduce((s, r) => s + num(r.monto), 0);
        return {
          ...base,
          titulo: 'Por qué se pierden ventas',
          columnas: [{ clave: 'motivo', titulo: 'Motivo', tipo: 'texto' }, { clave: 'pedidos', titulo: 'Pedidos afectados', tipo: 'entero' }, { clave: 'cancelados', titulo: 'Terminaron cancelados', tipo: 'entero' }, { clave: 'monto', titulo: 'Monto afectado', tipo: 'moneda' }, { clave: 'porcentaje', titulo: '% del monto', tipo: 'porcentaje' }],
          filas: rows.map((r) => ({ motivo: ETIQUETAS[r.motivo] ?? r.motivo, pedidos: num(r.pedidos), cancelados: num(r.cancelados), monto: dinero(r.monto), porcentaje: total > 0 ? Math.round((num(r.monto) / total) * 1000) / 10 : 0 })),
          totales: { pedidos: rows.reduce((s, r) => s + num(r.pedidos), 0), monto: dinero(total) },
        };
      }
      case 'preventistas': {
        // Ventas de cada preventista (las del pedido: el que tenía el comercio cuando se hizo) y su comisión estimada.
        const { rows } = await this.pool.query(
          `WITH v AS (${VENTAS})
           SELECT COALESCE(u.nombre, 'Sin preventista') AS nombre, u.comision_porcentaje AS comision,
                  COUNT(DISTINCT v.comercio_id) AS comercios, COUNT(*) AS pedidos,
                  COUNT(*) FILTER (WHERE p.usuario_id = u.id) AS cargados, SUM(v.importe) AS total
           FROM v JOIN pedidos p ON p.id = v.pedido_id LEFT JOIN usuarios u ON u.id = p.preventista_id
           WHERE ${rango} GROUP BY u.id, u.nombre, u.comision_porcentaje ORDER BY (u.id IS NULL), total DESC`,
          parametros,
        );
        const comisionDe = (r: { total: unknown; comision: unknown }): number | null => (r.comision == null ? null : (num(r.total) * num(r.comision)) / 100);
        return {
          ...base,
          titulo: 'Ventas por preventista',
          columnas: [{ clave: 'nombre', titulo: 'Preventista', tipo: 'texto' }, { clave: 'comercios', titulo: 'Comercios que compraron', tipo: 'entero' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'cargados', titulo: 'Cargados por él', tipo: 'entero' }, { clave: 'total', titulo: 'Ventas', tipo: 'moneda' }, { clave: 'comision_pct', titulo: 'Comisión %', tipo: 'porcentaje' }, { clave: 'comision', titulo: 'Comisión', tipo: 'moneda' }],
          filas: rows.map((r) => ({ nombre: r.nombre, comercios: num(r.comercios), pedidos: num(r.pedidos), cargados: num(r.cargados), total: dinero(r.total), comision_pct: r.comision == null ? null : num(r.comision), comision: comisionDe(r) === null ? null : dinero(comisionDe(r)) })),
          totales: { pedidos: rows.reduce((s, r) => s + num(r.pedidos), 0), cargados: rows.reduce((s, r) => s + num(r.cargados), 0), total: dinero(rows.reduce((s, r) => s + num(r.total), 0)), comision: dinero(rows.reduce((s, r) => s + (comisionDe(r) ?? 0), 0)) },
        };
      }
      case 'faltantes': {
        // Productos que se quisieron pedir y no había: orienta la reposición.
        const { rows } = await this.pool.query(
          `SELECT p.codigo, p.nombre, p.stock, p.stock_minimo, COUNT(*) AS veces, COALESCE(SUM(i.cantidad_faltante), 0) AS unidades, COALESCE(SUM(i.monto_afectado), 0) AS monto
           FROM pedido_incidencias i JOIN detalle_pedido l ON l.id = i.detalle_pedido_id JOIN productos p ON p.id = l.producto_id
           WHERE i.distribuidora_id = $1 AND i.motivo = 'sin_stock' AND (i.creado_en AT TIME ZONE '${ZONA_HORARIA}')::date BETWEEN $2::date AND $3::date
           GROUP BY p.id ORDER BY unidades DESC, monto DESC LIMIT $4`,
          [...parametros, f.limite],
        );
        return {
          ...base,
          titulo: 'Productos con faltantes',
          columnas: [{ clave: 'codigo', titulo: 'Código', tipo: 'texto' }, { clave: 'nombre', titulo: 'Producto', tipo: 'texto' }, { clave: 'veces', titulo: 'Veces sin stock', tipo: 'entero' }, { clave: 'unidades', titulo: 'Unidades que faltaron', tipo: 'entero' }, { clave: 'monto', titulo: 'Venta perdida', tipo: 'moneda' }, { clave: 'stock', titulo: 'Stock actual', tipo: 'entero' }, { clave: 'stock_minimo', titulo: 'Stock mínimo', tipo: 'entero' }],
          filas: rows.map((r) => ({ codigo: r.codigo, nombre: r.nombre, veces: num(r.veces), unidades: num(r.unidades), monto: dinero(r.monto), stock: num(r.stock), stock_minimo: num(r.stock_minimo) })),
          totales: { veces: rows.reduce((s, r) => s + num(r.veces), 0), unidades: rows.reduce((s, r) => s + num(r.unidades), 0), monto: dinero(rows.reduce((s, r) => s + num(r.monto), 0)) },
        };
      }
    }
  }
}
