import type { Cliente, Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { conflicto, datosInvalidos, noEncontrado } from '../../errores.js';
import { calcularLinea, centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { armarPagina, escaparLike, type Pagina } from '../../utilidades/esquemas.js';
import { ofertaVigenteSql } from '../promociones/precio-vigente.js';
import { registrarMovimiento } from '../stock/stock.servicio.js';
import { borrarImagenDeProducto, guardarImagenDeProducto } from './imagenes.js';
import type { DatosActualizarPrecios, DatosCrearProducto, DatosEditarProducto, FiltrosCatalogo, FiltrosProductos } from './productos.esquemas.js';

/** Una categoría con una muestra de sus productos (para la portada del catálogo). */
export interface SeccionDelCatalogo {
  categoriaId: number | null;
  nombre: string;
  /** Todos los productos de la categoría (la muestra trae solo los primeros). */
  total: number;
  productos: ProductoCatalogo[];
}

/** Etiqueta tal como la ve el comercio: solo las que tienen productos para pedir. */
export interface EtiquetaDelCatalogo {
  id: number;
  nombre: string;
  cantidadProductos: number;
}

export type UnidadVenta = 'unidad' | 'caja' | 'bulto' | 'pack' | 'display';

/** Producto tal como lo ve quien gestiona el catálogo. */
export interface Producto {
  id: number;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  imagenUrl: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  /** Precio por unidad de venta, IVA incluido ("62000.00"). */
  precio: string;
  alicuotaIva: number;
  /** Precio sin IVA ("51239.67"). */
  precioNeto: string;
  stock: number;
  stockReservado: number;
  /** Lo que se puede prometer en un pedido nuevo: stock − reservado. */
  stockDisponible: number;
  stockMinimo: number;
  bajoMinimo: boolean;
  activo: boolean;
  precioActualizadoEn: Date;
  /** Etiquetas del producto, por nombre. */
  etiquetas: { id: number; nombre: string }[];
}

export type Disponibilidad = 'disponible' | 'ultimas' | 'sin_stock';

/** Producto tal como lo ve el comercio: sin cantidades exactas de stock ni datos internos. */
export interface ProductoCatalogo {
  id: number;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  imagenUrl: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  precio: string;
  alicuotaIva: number;
  /** Precio sin IVA (con la oferta, si la hay). */
  precioNeto: string;
  disponibilidad: Disponibilidad;
  /** Con una oferta vigente, `precio` es el de oferta y acá va el normal (para mostrarlo tachado). */
  precioNormal?: string;
  /** Hasta cuándo rige la oferta ('aaaa-mm-dd'). */
  ofertaHasta?: string;
}

type Fila = {
  id: number;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  imagen_url: string | null;
  categoria_id: number | null;
  categoria_nombre: string | null;
  unidad_venta: UnidadVenta;
  unidades_por_bulto: number;
  precio: string;
  alicuota_iva: string;
  stock: number;
  stock_reservado: number;
  stock_minimo: number;
  activo: boolean;
  precio_actualizado_en: Date;
  total?: string;
  /** Solo en la gestión: las etiquetas del producto. */
  etiquetas?: { id: number; nombre: string }[];
  /** Solo en el catálogo: la oferta vigente, si hay. */
  precio_oferta?: string | null;
  oferta_hasta?: string | null;
  rn?: string;
  total_cat?: string;
};

const SELECT = `
  SELECT p.id, p.codigo, p.nombre, p.descripcion, p.imagen_url, p.categoria_id, c.nombre AS categoria_nombre,
         p.unidad_venta, p.unidades_por_bulto, p.precio, p.alicuota_iva, p.stock, p.stock_reservado,
         p.stock_minimo, p.activo, p.precio_actualizado_en`;
const DESDE = 'FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id';
/** Para la gestión: además, las etiquetas de cada producto. */
const SELECT_GESTION = `${SELECT},
         COALESCE((SELECT json_agg(json_build_object('id', e.id, 'nombre', e.nombre) ORDER BY LOWER(e.nombre)) FROM producto_etiquetas pe JOIN etiquetas e ON e.id = pe.etiqueta_id WHERE pe.producto_id = p.id), '[]'::json) AS etiquetas`;

function aProducto(f: Fila): Producto {
  const alicuota = Number(f.alicuota_iva);
  return {
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    descripcion: f.descripcion,
    imagenUrl: f.imagen_url,
    categoriaId: f.categoria_id,
    categoriaNombre: f.categoria_nombre,
    unidadVenta: f.unidad_venta,
    unidadesPorBulto: f.unidades_por_bulto,
    precio: f.precio,
    alicuotaIva: alicuota,
    precioNeto: centavosAPesos(calcularLinea(pesosACentavos(f.precio), 1, alicuota).subtotalNeto),
    stock: f.stock,
    stockReservado: f.stock_reservado,
    stockDisponible: f.stock - f.stock_reservado,
    stockMinimo: f.stock_minimo,
    bajoMinimo: f.stock <= f.stock_minimo,
    activo: f.activo,
    precioActualizadoEn: f.precio_actualizado_en,
    etiquetas: f.etiquetas ?? [],
  };
}

function aProductoCatalogo(f: Fila): ProductoCatalogo {
  const disponible = f.stock - f.stock_reservado;
  const enOferta = f.precio_oferta !== undefined && f.precio_oferta !== null;
  const precioVigente = enOferta ? centavosAPesos(pesosACentavos(f.precio_oferta!)) : f.precio;
  return {
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    descripcion: f.descripcion,
    imagenUrl: f.imagen_url,
    categoriaId: f.categoria_id,
    categoriaNombre: f.categoria_nombre,
    unidadVenta: f.unidad_venta,
    unidadesPorBulto: f.unidades_por_bulto,
    precio: precioVigente,
    alicuotaIva: Number(f.alicuota_iva),
    precioNeto: centavosAPesos(calcularLinea(pesosACentavos(precioVigente), 1, Number(f.alicuota_iva)).subtotalNeto),
    disponibilidad: disponible <= 0 ? 'sin_stock' : disponible <= f.stock_minimo ? 'ultimas' : 'disponible',
    ...(enOferta ? { precioNormal: f.precio, ofertaHasta: f.oferta_hasta! } : {}),
  };
}

const COLUMNAS_EDITABLES: Record<Exclude<keyof DatosEditarProducto, 'etiquetaIds'>, string> = {
  nombre: 'nombre',
  codigo: 'codigo',
  descripcion: 'descripcion',
  categoriaId: 'categoria_id',
  unidadVenta: 'unidad_venta',
  unidadesPorBulto: 'unidades_por_bulto',
  precio: 'precio',
  alicuotaIva: 'alicuota_iva',
  stockMinimo: 'stock_minimo',
  activo: 'activo',
};

const ORDENES = { nombre: 'p.nombre', precio: 'p.precio', stock: 'p.stock', actualizado: 'p.precio_actualizado_en' } as const;

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;

/** Traduce los errores de restricción de la base a errores comprensibles para quien usa la pantalla. */
function traducir(error: unknown): never {
  const codigo = codigoPg(error);
  if (codigo === '23505') throw conflicto('Ya existe un producto con ese código', 'CODIGO_EN_USO');
  if (codigo === '23503') throw datosInvalidos('La categoría o alguna etiqueta indicada no existe');
  throw error;
}

/** Pone las etiquetas a un producto (todas tienen que ser de la distribuidora). */
async function asignarEtiquetas(c: Cliente, distribuidoraId: number, productoId: number, etiquetaIds: number[]): Promise<void> {
  const ids = [...new Set(etiquetaIds)];
  if (ids.length === 0) return;
  const { rows } = await c.query('SELECT 1 FROM etiquetas WHERE distribuidora_id = $1 AND id = ANY($2::int[])', [distribuidoraId, ids]);
  if (rows.length !== ids.length) throw datosInvalidos('Alguna de las etiquetas no existe', [{ campo: 'etiquetaIds', mensaje: 'Etiqueta inexistente' }]);
  await c.query('INSERT INTO producto_etiquetas (distribuidora_id, producto_id, etiqueta_id) SELECT $1, $2, e FROM unnest($3::int[]) AS e ON CONFLICT DO NOTHING', [distribuidoraId, productoId, ids]);
}

export class ServicioProductos {
  constructor(
    private readonly pool: Pool,
  ) {}

  async listar(actor: UsuarioAutenticado, f: FiltrosProductos): Promise<Pagina<Producto>> {
    const condiciones = ['p.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    if (f.estado === 'activos') condiciones.push('p.activo');
    if (f.estado === 'inactivos') condiciones.push('NOT p.activo');
    if (f.categoriaId) agregar((m) => `p.categoria_id = ${m}`, f.categoriaId);
    if (f.etiquetaId) agregar((m) => `EXISTS (SELECT 1 FROM producto_etiquetas pe WHERE pe.producto_id = p.id AND pe.etiqueta_id = ${m})`, f.etiquetaId);
    if (f.bajoStock) condiciones.push('p.stock <= p.stock_minimo');
    if (f.buscar) agregar((m) => `(p.nombre ILIKE ${m} OR p.codigo ILIKE ${m})`, `%${escaparLike(f.buscar)}%`);
    valores.push(f.limite, (f.pagina - 1) * f.limite);

    const { rows } = await this.pool.query<Fila>(
      `${SELECT_GESTION}, COUNT(*) OVER() AS total ${DESDE}
       WHERE ${condiciones.join(' AND ')}
       ORDER BY ${ORDENES[f.orden]} ${f.direccion === 'desc' ? 'DESC' : 'ASC'}, p.id
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return armarPagina(rows.map(aProducto), rows[0]?.total ? Number(rows[0].total) : 0, f.pagina, f.limite);
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<Producto> {
    return aProducto(await this.buscar(this.pool, actor.distribuidoraId, id));
  }

  async crear(actor: UsuarioAutenticado, d: DatosCrearProducto, ip: string | null): Promise<Producto> {
    const id = await enTransaccion(this.pool, async (c) => {
      let nuevoId: number;
      try {
        const { rows } = await c.query<{ id: number }>(
          `INSERT INTO productos (distribuidora_id, categoria_id, codigo, nombre, descripcion, unidad_venta,
                                  unidades_por_bulto, precio, alicuota_iva, stock_minimo)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [actor.distribuidoraId, d.categoriaId ?? null, d.codigo ?? null, d.nombre, d.descripcion ?? null, d.unidadVenta, d.unidadesPorBulto, d.precio, d.alicuotaIva, d.stockMinimo],
        );
        nuevoId = rows[0]!.id;
      } catch (error) {
        traducir(error);
      }
      if (d.etiquetaIds && d.etiquetaIds.length > 0) await asignarEtiquetas(c, actor.distribuidoraId, nuevoId, d.etiquetaIds);
      if (d.stockInicial > 0) {
        await registrarMovimiento(c, {
          distribuidoraId: actor.distribuidoraId,
          productoId: nuevoId,
          tipo: 'ingreso',
          cantidad: d.stockInicial,
          usuarioId: actor.id,
          motivo: 'Stock inicial',
        });
      }
      return nuevoId;
    });
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'producto.crear',
      entidad: 'producto',
      entidadId: id,
      datos: { nombre: d.nombre, codigo: d.codigo ?? null, precio: d.precio, alicuotaIva: d.alicuotaIva, stockInicial: d.stockInicial, etiquetas: d.etiquetaIds?.length ?? 0 },
      ip,
    });
    return this.obtener(actor, id);
  }

  async editar(actor: UsuarioAutenticado, id: number, todosLosCambios: DatosEditarProducto, ip: string | null): Promise<Producto> {
    const { etiquetaIds, ...cambios } = todosLosCambios;
    const resumen = await enTransaccion(this.pool, async (c) => {
      const actual = aProducto(await this.buscar(c, actor.distribuidoraId, id, true));
      const actualPorCampo: Record<keyof typeof cambios, unknown> = {
        nombre: actual.nombre,
        codigo: actual.codigo,
        descripcion: actual.descripcion,
        categoriaId: actual.categoriaId,
        unidadVenta: actual.unidadVenta,
        unidadesPorBulto: actual.unidadesPorBulto,
        precio: actual.precio,
        alicuotaIva: actual.alicuotaIva,
        stockMinimo: actual.stockMinimo,
        activo: actual.activo,
      };

      const asignaciones: string[] = [];
      const valores: unknown[] = [id, actor.distribuidoraId];
      const diferencias: Record<string, { antes: unknown; despues: unknown }> = {};
      for (const campo of Object.keys(cambios) as (keyof typeof cambios)[]) {
        const nuevo = cambios[campo] === undefined ? undefined : (cambios[campo] ?? null);
        if (nuevo === undefined) continue;
        const antes = actualPorCampo[campo];
        const igual = campo === 'precio' ? Number(antes) === Number(nuevo) : antes === nuevo;
        if (igual) continue;
        valores.push(nuevo);
        asignaciones.push(`${COLUMNAS_EDITABLES[campo]} = $${valores.length}`);
        diferencias[campo] = { antes, despues: nuevo };
      }
      if (asignaciones.length > 0) {
        try {
          await c.query(`UPDATE productos SET ${asignaciones.join(', ')} WHERE id = $1 AND distribuidora_id = $2`, valores);
        } catch (error) {
          traducir(error);
        }
      }
      if (etiquetaIds !== undefined) {
        const antes = actual.etiquetas.map((e) => e.id).sort((a, b) => a - b);
        const despues = [...new Set(etiquetaIds)].sort((a, b) => a - b);
        if (antes.join() !== despues.join()) {
          await c.query('DELETE FROM producto_etiquetas WHERE producto_id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
          await asignarEtiquetas(c, actor.distribuidoraId, id, despues);
          diferencias.etiquetas = { antes, despues };
        }
      }
      return diferencias;
    });

    if (Object.keys(resumen).length > 0) {
      const accion = resumen.precio ? 'producto.cambio_precio' : resumen.activo ? (resumen.activo.despues ? 'producto.activar' : 'producto.desactivar') : 'producto.editar';
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion, entidad: 'producto', entidadId: id, datos: { cambios: resumen }, ip });
    }
    return this.obtener(actor, id);
  }

  /**
   * Cambia el precio de varios productos en una sola transacción: o se aplican todos o ninguno. Cada cambio queda en la
   * auditoría (precio anterior y nuevo) y los pedidos ya enviados conservan el precio con el que se hicieron.
   */
  async actualizarPrecios(actor: UsuarioAutenticado, d: DatosActualizarPrecios, ip: string | null): Promise<{ actualizados: number; sinCambios: number }> {
    const ids = d.cambios.map((x) => x.productoId);
    return enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number; precio: string }>('SELECT id, precio FROM productos WHERE distribuidora_id = $1 AND id = ANY($2::int[]) ORDER BY id FOR UPDATE', [actor.distribuidoraId, ids]);
      if (rows.length !== ids.length) throw noEncontrado('Alguno de los productos');
      const anterior = new Map(rows.map((r) => [r.id, r.precio]));
      const aCambiar = d.cambios.filter((x) => Number(anterior.get(x.productoId)) !== Number(x.precio));
      if (aCambiar.length > 0) {
        await c.query(
          `UPDATE productos p SET precio = v.precio
           FROM (SELECT unnest($2::int[]) AS id, unnest($3::numeric[]) AS precio) v
           WHERE p.id = v.id AND p.distribuidora_id = $1`,
          [actor.distribuidoraId, aCambiar.map((x) => x.productoId), aCambiar.map((x) => x.precio)],
        );
        for (const x of aCambiar) {
          await registrarAuditoria(c, {
            distribuidoraId: actor.distribuidoraId,
            usuarioId: actor.id,
            accion: 'producto.cambio_precio',
            entidad: 'producto',
            entidadId: x.productoId,
            datos: { cambios: { precio: { antes: anterior.get(x.productoId), despues: x.precio } }, masivo: true },
            ip,
          });
        }
        await registrarAuditoria(c, {
          distribuidoraId: actor.distribuidoraId,
          usuarioId: actor.id,
          accion: 'producto.cambio_precios_masivo',
          entidad: 'producto',
          datos: { cantidad: aCambiar.length, sinCambios: ids.length - aCambiar.length, descripcion: d.descripcion ?? null },
          ip,
        });
      }
      return { actualizados: aCambiar.length, sinCambios: ids.length - aCambiar.length };
    });
  }

  /** Reemplaza la imagen del producto (se guarda en la base de datos) y borra la anterior. */
  async guardarImagen(actor: UsuarioAutenticado, id: number, datos: Buffer, ip: string | null): Promise<Producto> {
    const actual = await this.buscar(this.pool, actor.distribuidoraId, id);
    const url = await guardarImagenDeProducto(this.pool, actor.distribuidoraId, datos);
    await this.pool.query('UPDATE productos SET imagen_url = $3 WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId, url]);
    await borrarImagenDeProducto(this.pool, actor.distribuidoraId, actual.imagen_url);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'producto.imagen', entidad: 'producto', entidadId: id, ip });
    return this.obtener(actor, id);
  }

  async quitarImagen(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<Producto> {
    const actual = await this.buscar(this.pool, actor.distribuidoraId, id);
    await this.pool.query('UPDATE productos SET imagen_url = NULL WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
    await borrarImagenDeProducto(this.pool, actor.distribuidoraId, actual.imagen_url);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'producto.quitar_imagen', entidad: 'producto', entidadId: id, ip });
    return this.obtener(actor, id);
  }

  /** Catálogo para armar pedidos: solo productos activos, agrupados por categoría, sin cantidades de stock. */
  async catalogo(actor: UsuarioAutenticado, f: FiltrosCatalogo): Promise<Pagina<ProductoCatalogo>> {
    const condiciones = ['p.distribuidora_id = $1', 'p.activo'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    if (f.categoriaId) agregar((m) => `p.categoria_id = ${m}`, f.categoriaId);
    if (f.buscar) agregar((m) => `(p.nombre ILIKE ${m} OR p.codigo ILIKE ${m})`, `%${escaparLike(f.buscar)}%`);
    if (f.ofertas || f.campana) condiciones.push('o.precio_promocional IS NOT NULL');
    if (f.etiquetaId) agregar((m) => `EXISTS (SELECT 1 FROM producto_etiquetas pe WHERE pe.producto_id = p.id AND pe.etiqueta_id = ${m})`, f.etiquetaId);
    if (f.campana) {
      const [tipo, valor] = [f.campana.slice(0, 1), f.campana.slice(2)];
      if (tipo === 'l') agregar((m) => `o.lote = ${m}`, valor);
      else agregar((m) => `o.promo_id = ${m}::int`, valor);
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);

    const { rows } = await this.pool.query<Fila>(
      `${SELECT}, o.precio_promocional AS precio_oferta, o.hasta AS oferta_hasta, COUNT(*) OVER() AS total ${DESDE} ${ofertaVigenteSql('p')}
       WHERE ${condiciones.join(' AND ')}
       ORDER BY c.nombre NULLS LAST, p.nombre, p.id
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return armarPagina(rows.map(aProductoCatalogo), rows[0]?.total ? Number(rows[0].total) : 0, f.pagina, f.limite);
  }

  /** Productos activos del catálogo por su número (con el precio y la oferta de hoy), en el orden que se pidan. Sirve para armar sugerencias. */
  async catalogoPorIds(actor: UsuarioAutenticado, ids: number[]): Promise<ProductoCatalogo[]> {
    if (ids.length === 0) return [];
    const { rows } = await this.pool.query<Fila>(
      `${SELECT}, o.precio_promocional AS precio_oferta, o.hasta AS oferta_hasta ${DESDE} ${ofertaVigenteSql('p')}
       WHERE p.distribuidora_id = $1 AND p.activo AND p.id = ANY($2::int[])`,
      [actor.distribuidoraId, ids],
    );
    const porId = new Map(rows.map((f) => [f.id, aProductoCatalogo(f)]));
    return ids.flatMap((id) => porId.get(id) ?? []);
  }

  /**
   * Portada del catálogo: cada categoría con sus primeros productos (para recorrer el catálogo por secciones, con «mostrar
   * todos» a cada una). Solo productos activos.
   */
  async secciones(actor: UsuarioAutenticado, limite: number): Promise<SeccionDelCatalogo[]> {
    const { rows } = await this.pool.query<Fila>(
      `SELECT * FROM (
         ${SELECT}, o.precio_promocional AS precio_oferta, o.hasta AS oferta_hasta,
                ROW_NUMBER() OVER (PARTITION BY p.categoria_id ORDER BY p.nombre, p.id) AS rn,
                COUNT(*) OVER (PARTITION BY p.categoria_id) AS total_cat
         ${DESDE} ${ofertaVigenteSql('p')}
         WHERE p.distribuidora_id = $1 AND p.activo
       ) t WHERE t.rn <= $2 ORDER BY t.categoria_nombre NULLS LAST, t.rn`,
      [actor.distribuidoraId, limite],
    );
    const secciones: SeccionDelCatalogo[] = [];
    for (const f of rows) {
      let s = secciones.find((x) => x.categoriaId === f.categoria_id);
      if (!s) {
        s = { categoriaId: f.categoria_id, nombre: f.categoria_nombre ?? 'Otros productos', total: Number(f.total_cat), productos: [] };
        secciones.push(s);
      }
      s.productos.push(aProductoCatalogo(f));
    }
    return secciones;
  }

  /** Etiquetas que tienen productos activos (para filtrar el catálogo). */
  async etiquetasDelCatalogo(actor: UsuarioAutenticado): Promise<EtiquetaDelCatalogo[]> {
    const { rows } = await this.pool.query<{ id: number; nombre: string; cantidad: string }>(
      `SELECT e.id, e.nombre, COUNT(p.id) AS cantidad
       FROM etiquetas e JOIN producto_etiquetas pe ON pe.etiqueta_id = e.id JOIN productos p ON p.id = pe.producto_id AND p.activo
       WHERE e.distribuidora_id = $1 GROUP BY e.id ORDER BY LOWER(e.nombre)`,
      [actor.distribuidoraId],
    );
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, cantidadProductos: Number(r.cantidad) }));
  }

  private async buscar(db: Pool | Cliente, distribuidoraId: number, id: number, bloquear = false): Promise<Fila> {
    const { rows } = await db.query<Fila>(
      `${SELECT_GESTION} ${DESDE} WHERE p.id = $1 AND p.distribuidora_id = $2 ${bloquear ? 'FOR UPDATE OF p' : ''}`,
      [id, distribuidoraId],
    );
    // Un producto de otra distribuidora se trata como inexistente.
    if (!rows[0]) throw noEncontrado('El producto');
    return rows[0];
  }
}
