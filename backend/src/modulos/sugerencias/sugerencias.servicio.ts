import type { Pool } from '../../db/pool.js';
import { calcularSugerencias, MINIMO_DE_PEDIDOS, type PedidoHistorico } from '../../dominio/sugerencias.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import { prohibido } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { ProductoCatalogo, ServicioProductos } from '../productos/productos.servicio.js';

/** Cuánta historia se mira: los últimos pedidos, de los últimos meses. */
const PEDIDOS_A_MIRAR = 30;
const DIAS_DE_HISTORIA = 180;

export interface ProductoSugerido {
  producto: ProductoCatalogo;
  /** Cantidad que se sugiere pedir (la que suele pedir). */
  cantidad: number;
  /** Por qué se sugiere, en una frase. */
  motivo: string;
}

export interface PedidoSugerido {
  /** Cuántos pedidos anteriores se miraron. */
  pedidosAnalizados: number;
  /** Faltan pedidos para poder sugerir algo. */
  faltaHistoria: boolean;
  sugerencias: ProductoSugerido[];
}

const hace = (dias: number): string => (dias === 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${dias} días`);

/** El «pedido sugerido» de un comercio: lo que suele pedir y ya le toca volver a pedir. */
export class ServicioSugerencias {
  constructor(
    private readonly pool: Pool,
    private readonly productos: ServicioProductos,
  ) {}

  async pedidoSugerido(actor: UsuarioAutenticado): Promise<PedidoSugerido> {
    if (actor.rol !== 'comercio' || !actor.comercioId) throw prohibido('El pedido sugerido es para los comercios');
    const { rows } = await this.pool.query<{ pedido_id: number; fecha: string; producto_id: number; cantidad: number }>(
      `SELECT p.id AS pedido_id, (p.creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date::text AS fecha, d.producto_id, d.cantidad
       FROM pedidos p JOIN detalle_pedido d ON d.pedido_id = p.id
       WHERE p.comercio_id = $1 AND p.distribuidora_id = $2 AND p.estado <> 'cancelado' AND p.creado_en >= NOW() - ($3 || ' days')::interval
       ORDER BY p.creado_en DESC, p.id DESC`,
      [actor.comercioId, actor.distribuidoraId, String(DIAS_DE_HISTORIA)],
    );
    const porPedido = new Map<number, PedidoHistorico>();
    for (const r of rows) {
      const pedido = porPedido.get(r.pedido_id) ?? { fecha: r.fecha, lineas: [] };
      pedido.lineas.push({ productoId: r.producto_id, cantidad: r.cantidad });
      porPedido.set(r.pedido_id, pedido);
    }
    const historial = [...porPedido.values()].slice(0, PEDIDOS_A_MIRAR);
    if (historial.length < MINIMO_DE_PEDIDOS) return { pedidosAnalizados: historial.length, faltaHistoria: true, sugerencias: [] };

    const calculadas = calcularSugerencias(historial, hoyArgentina(new Date()));
    const catalogo = await this.productos.catalogoPorIds(actor, calculadas.map((s) => s.productoId));
    const porId = new Map(catalogo.map((p) => [p.id, p]));
    const sugerencias: ProductoSugerido[] = [];
    for (const s of calculadas) {
      const producto = porId.get(s.productoId);
      // Un producto dado de baja o sin stock no se puede pedir: no se sugiere.
      if (!producto || producto.disponibilidad === 'sin_stock') continue;
      sugerencias.push({ producto, cantidad: s.cantidad, motivo: `Lo pedís cada ${s.cadaDias} ${s.cadaDias === 1 ? 'día' : 'días'} · el último fue ${hace(s.hace)}` });
    }
    return { pedidosAnalizados: historial.length, faltaHistoria: false, sugerencias };
  }
}
