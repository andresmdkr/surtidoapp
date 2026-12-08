import type { Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { conflicto, datosInvalidos, noEncontrado } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { borrarImagenDeProducto, guardarImagenDeProducto } from '../productos/imagenes.js';
import type { UnidadVenta } from '../productos/productos.servicio.js';
import { HOY_ARGENTINA_SQL } from './precio-vigente.js';
import type { DatosCrearLote, DatosCrearPromocion, DatosEditarLote, DatosEditarPromocion } from './promociones.esquemas.js';

/**
 * vigente: rige hoy · programada: todavía no empezó · vencida: ya terminó · pausada: la apagó el administrador ·
 * sin_efecto: el precio normal bajó por debajo del de oferta, así que la oferta ya no baja nada.
 */
export type EstadoPromocion = 'vigente' | 'programada' | 'vencida' | 'pausada' | 'sin_efecto';

export interface Promocion {
  id: number;
  productoId: number;
  producto: { nombre: string; codigo: string | null; imagenUrl: string | null; unidadVenta: UnidadVenta; unidadesPorBulto: number };
  /** Precio normal de hoy (IVA incluido). */
  precioNormal: string;
  precioPromocional: string;
  /** Porcentaje de descuento, redondeado. */
  descuento: number;
  desde: string;
  hasta: string;
  activa: boolean;
  estado: EstadoPromocion;
  /** Las ofertas cargadas juntas (varios productos con el mismo descuento) comparten lote y, si se lo puso, título. */
  lote: string | null;
  titulo: string | null;
  /** El afiche de la promoción (lo que ve el comercio en su inicio). */
  imagenUrl: string | null;
}

/** Una promoción vigente tal como la ve el comercio: lo que se muestra en su inicio y se toca para ver sus productos. */
export interface Campana {
  /** «l:<lote>» o «p:<id>»: sirve para filtrar el catálogo (`?campana=`). */
  clave: string;
  titulo: string;
  imagenUrl: string | null;
  descuentoMin: number;
  descuentoMax: number;
  /** Hasta cuándo rige ('aaaa-mm-dd'). */
  hasta: string;
  cantidadProductos: number;
  /** Fotos de algunos de sus productos (por si la promoción no tiene afiche). */
  fotos: string[];
}

interface Fila {
  id: number;
  producto_id: number;
  nombre: string;
  codigo: string | null;
  producto_imagen: string | null;
  unidad_venta: UnidadVenta;
  unidades_por_bulto: number;
  precio: string;
  precio_promocional: string;
  desde: string;
  hasta: string;
  activa: boolean;
  hoy: string;
  lote: string | null;
  titulo: string | null;
  imagen_url: string | null;
}

const SELECT = `
  SELECT pr.id, pr.producto_id, p.nombre, p.codigo, p.imagen_url AS producto_imagen, p.unidad_venta, p.unidades_por_bulto, p.precio,
         pr.precio_promocional, pr.desde::text AS desde, pr.hasta::text AS hasta, pr.activa, pr.lote, pr.titulo, pr.imagen_url AS imagen_url, ${HOY_ARGENTINA_SQL}::text AS hoy
  FROM promociones pr JOIN productos p ON p.id = pr.producto_id`;

/** Porcentaje que se ahorra con la oferta, redondeado. */
export function porcentajeDeDescuento(precioNormal: string, precioPromocional: string): number {
  const normal = pesosACentavos(precioNormal);
  if (normal <= 0) return 0;
  return Math.round(((normal - pesosACentavos(precioPromocional)) / normal) * 100);
}

function estadoDe(f: Fila): EstadoPromocion {
  if (!f.activa) return 'pausada';
  if (f.hasta < f.hoy) return 'vencida';
  if (f.desde > f.hoy) return 'programada';
  return pesosACentavos(f.precio_promocional) < pesosACentavos(f.precio) ? 'vigente' : 'sin_efecto';
}

function aPromocion(f: Fila): Promocion {
  return {
    id: f.id,
    productoId: f.producto_id,
    producto: { nombre: f.nombre, codigo: f.codigo, imagenUrl: f.producto_imagen, unidadVenta: f.unidad_venta, unidadesPorBulto: f.unidades_por_bulto },
    precioNormal: centavosAPesos(pesosACentavos(f.precio)),
    precioPromocional: centavosAPesos(pesosACentavos(f.precio_promocional)),
    descuento: porcentajeDeDescuento(f.precio, f.precio_promocional),
    desde: f.desde,
    hasta: f.hasta,
    activa: f.activa,
    estado: estadoDe(f),
    lote: f.lote,
    titulo: f.titulo,
    imagenUrl: f.imagen_url,
  };
}

/** Precio de oferta con un descuento, redondeado al peso (como se ponen las ofertas en un mayorista). */
export function precioConDescuento(precioNormal: string, descuento: number): string {
  return centavosAPesos(Math.round((pesosACentavos(precioNormal) * (100 - descuento)) / 100 / 100) * 100);
}

/** «A, B, C y 4 más» para mensajes con muchos productos. */
function resumirNombres(nombres: string[], max = 4): string {
  return nombres.length <= max ? nombres.join(', ') : `${nombres.slice(0, max).join(', ')} y ${nombres.length - max} más`;
}

const formatearPesos = (valor: string): string => `$${Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Ofertas: un precio promocional de un producto durante unas fechas. */
export class ServicioPromociones {
  constructor(private readonly pool: Pool) {}

  async listar(actor: UsuarioAutenticado): Promise<Promocion[]> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.distribuidora_id = $1 ORDER BY pr.desde DESC, pr.id DESC LIMIT 500`, [actor.distribuidoraId]);
    return rows.map(aPromocion);
  }

  /** Las promociones que rigen hoy, agrupadas como las ve el comercio (una por lote o por oferta suelta). */
  async campanas(actor: UsuarioAutenticado): Promise<Campana[]> {
    const { rows } = await this.pool.query<{ id: number; lote: string | null; titulo: string | null; imagen_url: string | null; hasta: string; precio_promocional: string; precio: string; nombre: string; producto_imagen: string | null }>(
      `SELECT pr.id, pr.lote::text AS lote, pr.titulo, pr.imagen_url, pr.hasta::text AS hasta, pr.precio_promocional, p.precio, p.nombre, p.imagen_url AS producto_imagen
       FROM promociones pr JOIN productos p ON p.id = pr.producto_id
       WHERE pr.distribuidora_id = $1 AND p.activo AND pr.activa AND ${HOY_ARGENTINA_SQL} BETWEEN pr.desde AND pr.hasta AND pr.precio_promocional < p.precio
       ORDER BY pr.hasta, pr.id`,
      [actor.distribuidoraId],
    );
    const grupos = new Map<string, typeof rows>();
    for (const r of rows) {
      const clave = r.lote ? `l:${r.lote}` : `p:${r.id}`;
      grupos.set(clave, [...(grupos.get(clave) ?? []), r]);
    }
    // Primero las que tienen afiche propio, después las de varios productos y al final las ofertas sueltas; dentro de cada grupo, las que vencen antes.
    const peso = (items: typeof rows): number => (items[0]!.imagen_url ? 0 : items[0]!.lote ? 1 : 2);
    const ordenados = [...grupos].sort(([, a], [, b]) => peso(a) - peso(b));
    return ordenados.map(([clave, items]) => {
      const descuentos = items.map((i) => porcentajeDeDescuento(i.precio, i.precio_promocional));
      const primero = items[0]!;
      return {
        clave,
        titulo: primero.titulo ?? (items.length === 1 && !primero.lote ? primero.nombre : 'Ofertas'),
        imagenUrl: primero.imagen_url ?? (items.length === 1 && !primero.lote ? primero.producto_imagen : null),
        descuentoMin: Math.min(...descuentos),
        descuentoMax: Math.max(...descuentos),
        hasta: primero.hasta,
        cantidadProductos: items.length,
        fotos: items.flatMap((i) => (i.producto_imagen ? [i.producto_imagen] : [])).slice(0, 4),
      };
    });
  }

  /** Pone el afiche de una oferta suelta (`{ id }`) o de todo un lote (`{ lote }`). Devuelve las ofertas afectadas. */
  async guardarImagen(actor: UsuarioAutenticado, objetivo: { id: number } | { lote: string }, datos: Buffer, ip: string | null): Promise<Promocion[]> {
    const filas = await this.filasDe(actor, objetivo);
    const url = await guardarImagenDeProducto(this.pool, actor.distribuidoraId, datos);
    await this.pool.query('UPDATE promociones SET imagen_url = $3, actualizado_en = NOW() WHERE id = ANY($1::int[]) AND distribuidora_id = $2', [filas.map((f) => f.id), actor.distribuidoraId, url]);
    for (const anterior of new Set(filas.map((f) => f.imagen_url))) await borrarImagenDeProducto(this.pool, actor.distribuidoraId, anterior);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.imagen', entidad: 'promocion', datos: { ofertas: filas.length }, ip });
    return this.refrescar(actor, filas.map((f) => f.id));
  }

  async quitarImagen(actor: UsuarioAutenticado, objetivo: { id: number } | { lote: string }, ip: string | null): Promise<Promocion[]> {
    const filas = await this.filasDe(actor, objetivo);
    await this.pool.query('UPDATE promociones SET imagen_url = NULL, actualizado_en = NOW() WHERE id = ANY($1::int[]) AND distribuidora_id = $2', [filas.map((f) => f.id), actor.distribuidoraId]);
    for (const anterior of new Set(filas.map((f) => f.imagen_url))) await borrarImagenDeProducto(this.pool, actor.distribuidoraId, anterior);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.quitar_imagen', entidad: 'promocion', datos: { ofertas: filas.length }, ip });
    return this.refrescar(actor, filas.map((f) => f.id));
  }

  private async filasDe(actor: UsuarioAutenticado, objetivo: { id: number } | { lote: string }): Promise<Fila[]> {
    const { rows } = await this.pool.query<Fila>(
      'id' in objetivo ? `${SELECT} WHERE pr.id = $1 AND pr.distribuidora_id = $2` : `${SELECT} WHERE pr.lote = $1 AND pr.distribuidora_id = $2 ORDER BY p.nombre`,
      ['id' in objetivo ? objetivo.id : objetivo.lote, actor.distribuidoraId],
    );
    if (rows.length === 0) throw noEncontrado('La promoción');
    return rows;
  }

  private async refrescar(actor: UsuarioAutenticado, ids: number[]): Promise<Promocion[]> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.id = ANY($1::int[]) AND pr.distribuidora_id = $2 ORDER BY p.nombre`, [ids, actor.distribuidoraId]);
    return rows.map(aPromocion);
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<Promocion> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.id = $1 AND pr.distribuidora_id = $2`, [id, actor.distribuidoraId]);
    if (!rows[0]) throw noEncontrado('La promoción');
    return aPromocion(rows[0]);
  }

  async crear(actor: UsuarioAutenticado, d: DatosCrearPromocion, ip: string | null): Promise<Promocion> {
    const { rows: producto } = await this.pool.query<{ precio: string; activo: boolean; hoy: string }>(
      `SELECT precio, activo, ${HOY_ARGENTINA_SQL}::text AS hoy FROM productos WHERE id = $1 AND distribuidora_id = $2`,
      [d.productoId, actor.distribuidoraId],
    );
    if (!producto[0]) throw noEncontrado('El producto');
    if (!producto[0].activo) throw datosInvalidos('Ese producto está desactivado: activalo antes de ponerlo en oferta.', [{ campo: 'productoId', mensaje: 'Producto desactivado' }]);
    this.validar(producto[0].precio, d.precioPromocional, d.hasta, producto[0].hoy);
    await this.verificarSuperposicion(d.productoId, actor.distribuidoraId, d.desde, d.hasta);
    const { rows } = await this.pool.query<{ id: number }>(
      'INSERT INTO promociones (distribuidora_id, producto_id, precio_promocional, desde, hasta, creado_por, titulo) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [actor.distribuidoraId, d.productoId, d.precioPromocional, d.desde, d.hasta, actor.id, d.titulo ?? null],
    );
    const id = rows[0]!.id;
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.crear', entidad: 'promocion', entidadId: id, datos: { productoId: d.productoId, precioPromocional: d.precioPromocional, desde: d.desde, hasta: d.hasta }, ip });
    return this.obtener(actor, id);
  }

  async editar(actor: UsuarioAutenticado, id: number, cambios: DatosEditarPromocion, ip: string | null): Promise<Promocion> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.id = $1 AND pr.distribuidora_id = $2`, [id, actor.distribuidoraId]);
    const actual = rows[0];
    if (!actual) throw noEncontrado('La promoción');
    const precioPromocional = cambios.precioPromocional ?? actual.precio_promocional;
    const desde = cambios.desde ?? actual.desde;
    const hasta = cambios.hasta ?? actual.hasta;
    const activa = cambios.activa ?? actual.activa;
    if (hasta < desde) throw datosInvalidos('La oferta no puede terminar antes de empezar', [{ campo: 'hasta', mensaje: 'La oferta no puede terminar antes de empezar' }]);
    if (activa) {
      // Lo que se toca de una oferta que está en marcha tiene que seguir teniendo sentido hoy.
      if (cambios.activa !== undefined || cambios.desde !== undefined || cambios.hasta !== undefined) this.validar(actual.precio, precioPromocional, hasta, actual.hoy);
      else this.validar(actual.precio, precioPromocional, null, actual.hoy);
      await this.verificarSuperposicion(actual.producto_id, actor.distribuidoraId, desde, hasta, id);
    }
    await this.pool.query('UPDATE promociones SET precio_promocional = $3, desde = $4, hasta = $5, activa = $6, actualizado_en = NOW() WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId, precioPromocional, desde, hasta, activa]);
    const accion = cambios.activa === undefined ? 'promocion.editar' : activa ? 'promocion.activar' : 'promocion.pausar';
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion, entidad: 'promocion', entidadId: id, datos: { cambios }, ip });
    return this.obtener(actor, id);
  }

  /**
   * Pone en oferta varios productos con el mismo descuento: cada uno con su precio (redondeado al peso). Es todo o nada:
   * si alguno ya tiene otra oferta en esas fechas, o el descuento no le baja el precio, no se carga ninguno.
   */
  async crearLote(actor: UsuarioAutenticado, d: DatosCrearLote, ip: string | null): Promise<Promocion[]> {
    const ids = [...new Set(d.productoIds)];
    const { rows: productos } = await this.pool.query<{ id: number; nombre: string; precio: string; activo: boolean; hoy: string }>(
      `SELECT id, nombre, precio, activo, ${HOY_ARGENTINA_SQL}::text AS hoy FROM productos WHERE distribuidora_id = $1 AND id = ANY($2::int[])`,
      [actor.distribuidoraId, ids],
    );
    if (productos.length !== ids.length) throw noEncontrado('Alguno de los productos');
    const hoy = productos[0]!.hoy;
    if (d.hasta < hoy) throw datosInvalidos('La oferta ya venció: elegí una fecha de fin de hoy en adelante.', [{ campo: 'hasta', mensaje: 'La fecha de fin ya pasó' }]);
    const inactivos = productos.filter((p) => !p.activo);
    if (inactivos.length > 0) throw datosInvalidos(`Estos productos están desactivados: ${resumirNombres(inactivos.map((p) => p.nombre))}.`, [{ campo: 'productoIds', mensaje: 'Hay productos desactivados' }]);
    const precios = new Map(productos.map((p) => [p.id, precioConDescuento(p.precio, d.descuento)]));
    const sinEfecto = productos.filter((p) => pesosACentavos(precios.get(p.id)!) >= pesosACentavos(p.precio) || pesosACentavos(precios.get(p.id)!) <= 0);
    if (sinEfecto.length > 0) throw datosInvalidos(`Con ese descuento el precio no baja en: ${resumirNombres(sinEfecto.map((p) => p.nombre))}. Probá con un descuento mayor.`, [{ campo: 'descuento', mensaje: 'El descuento es muy chico para algún producto' }]);
    await this.verificarSuperposicionDeVarios(ids, actor.distribuidoraId, d.desde, d.hasta, []);

    const lote = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ lote: string }>('SELECT gen_random_uuid()::text AS lote');
      await c.query(
        `INSERT INTO promociones (distribuidora_id, producto_id, precio_promocional, desde, hasta, creado_por, lote, titulo)
         SELECT $1, t.producto, t.precio, $4, $5, $6, $7::uuid, $8 FROM unnest($2::int[], $3::numeric[]) AS t(producto, precio)`,
        [actor.distribuidoraId, ids, ids.map((id) => precios.get(id)!), d.desde, d.hasta, actor.id, rows[0]!.lote, d.titulo ?? null],
      );
      return rows[0]!.lote;
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.crear_lote', entidad: 'promocion', datos: { lote, productos: ids.length, descuento: d.descuento, desde: d.desde, hasta: d.hasta, titulo: d.titulo ?? null }, ip });
    return this.deUnLote(actor, lote);
  }

  /** Cambia a la vez todas las ofertas de un lote: título, descuento (recalcula cada precio), fechas, o las pausa/activa. */
  async editarLote(actor: UsuarioAutenticado, lote: string, cambios: DatosEditarLote, ip: string | null): Promise<Promocion[]> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.lote = $1 AND pr.distribuidora_id = $2 ORDER BY p.nombre`, [lote, actor.distribuidoraId]);
    if (rows.length === 0) throw noEncontrado('La promoción');
    const desde = cambios.desde ?? rows[0]!.desde;
    const hasta = cambios.hasta ?? rows[0]!.hasta;
    const activa = cambios.activa ?? rows[0]!.activa;
    const titulo = cambios.titulo === undefined ? rows[0]!.titulo : cambios.titulo;
    if (hasta < desde) throw datosInvalidos('La oferta no puede terminar antes de empezar', [{ campo: 'hasta', mensaje: 'La oferta no puede terminar antes de empezar' }]);
    const nuevoPrecio = new Map(rows.map((f) => [f.id, cambios.descuento === undefined ? f.precio_promocional : precioConDescuento(f.precio, cambios.descuento)]));
    if (activa) {
      const sinEfecto = rows.filter((f) => pesosACentavos(nuevoPrecio.get(f.id)!) >= pesosACentavos(f.precio) || pesosACentavos(nuevoPrecio.get(f.id)!) <= 0);
      if (sinEfecto.length > 0 && (cambios.descuento !== undefined || cambios.activa === true)) {
        throw datosInvalidos(`Con ese precio la oferta no baja el precio de: ${resumirNombres(sinEfecto.map((f) => f.nombre))}.`, [{ campo: 'descuento', mensaje: 'El descuento es muy chico para algún producto' }]);
      }
      if ((cambios.activa !== undefined || cambios.desde !== undefined || cambios.hasta !== undefined) && hasta < rows[0]!.hoy) {
        throw datosInvalidos('La oferta ya venció: elegí una fecha de fin de hoy en adelante.', [{ campo: 'hasta', mensaje: 'La fecha de fin ya pasó' }]);
      }
      await this.verificarSuperposicionDeVarios(rows.map((f) => f.producto_id), actor.distribuidoraId, desde, hasta, rows.map((f) => f.id));
    }
    await enTransaccion(this.pool, async (c) => {
      await c.query(
        `UPDATE promociones p SET precio_promocional = v.precio, desde = $3, hasta = $4, activa = $5, titulo = $6, actualizado_en = NOW()
         FROM unnest($2::int[], $7::numeric[]) AS v(id, precio) WHERE p.id = v.id AND p.distribuidora_id = $1`,
        [actor.distribuidoraId, rows.map((f) => f.id), desde, hasta, activa, titulo, rows.map((f) => nuevoPrecio.get(f.id)!)],
      );
    });
    const accion = cambios.activa === undefined ? 'promocion.editar_lote' : activa ? 'promocion.activar_lote' : 'promocion.pausar_lote';
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion, entidad: 'promocion', datos: { lote, productos: rows.length, cambios }, ip });
    return this.deUnLote(actor, lote);
  }

  /** Solo se borra un lote que todavía no empezó (ningún pedido pudo usarlo); uno que ya rigió se pausa. */
  async eliminarLote(actor: UsuarioAutenticado, lote: string, ip: string | null): Promise<void> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.lote = $1 AND pr.distribuidora_id = $2`, [lote, actor.distribuidoraId]);
    if (rows.length === 0) throw noEncontrado('La promoción');
    if (rows.some((f) => f.desde <= f.hoy)) throw conflicto('Esta promoción ya empezó: no se borra porque hay pedidos que pudieron usarla. Pausala para que deje de regir.', 'PROMOCION_EN_USO');
    await this.pool.query('DELETE FROM promociones WHERE lote = $1 AND distribuidora_id = $2', [lote, actor.distribuidoraId]);
    await borrarImagenDeProducto(this.pool, actor.distribuidoraId, rows[0]!.imagen_url);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.eliminar_lote', entidad: 'promocion', datos: { lote, productos: rows.length }, ip });
  }

  private async deUnLote(actor: UsuarioAutenticado, lote: string): Promise<Promocion[]> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.lote = $1 AND pr.distribuidora_id = $2 ORDER BY p.nombre`, [lote, actor.distribuidoraId]);
    return rows.map(aPromocion);
  }

  /** Solo se puede borrar una oferta que todavía no empezó (ningún pedido pudo usarla); una que ya rigió se pausa. */
  async eliminar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<void> {
    const { rows } = await this.pool.query<Fila>(`${SELECT} WHERE pr.id = $1 AND pr.distribuidora_id = $2`, [id, actor.distribuidoraId]);
    if (!rows[0]) throw noEncontrado('La promoción');
    if (rows[0].desde <= rows[0].hoy) throw conflicto('Esta oferta ya empezó: no se borra porque hay pedidos que pudieron usarla. Pausala para que deje de regir.', 'PROMOCION_EN_USO');
    await this.pool.query('DELETE FROM promociones WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
    await borrarImagenDeProducto(this.pool, actor.distribuidoraId, rows[0].imagen_url);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'promocion.eliminar', entidad: 'promocion', entidadId: id, datos: { productoId: rows[0].producto_id }, ip });
  }

  /** Igual que `verificarSuperposicion`, para varios productos a la vez: dice cuáles chocan. */
  private async verificarSuperposicionDeVarios(productoIds: number[], distribuidoraId: number, desde: string, hasta: string, ignorarIds: number[]): Promise<void> {
    const { rows } = await this.pool.query<{ nombre: string }>(
      `SELECT DISTINCT p.nombre FROM promociones pr JOIN productos p ON p.id = pr.producto_id
       WHERE pr.distribuidora_id = $1 AND pr.producto_id = ANY($2::int[]) AND pr.activa AND NOT (pr.id = ANY($3::int[])) AND pr.desde <= $5 AND pr.hasta >= $4 ORDER BY 1`,
      [distribuidoraId, productoIds, ignorarIds, desde, hasta],
    );
    if (rows.length > 0) throw conflicto(`Ya tienen otra oferta en esas fechas: ${resumirNombres(rows.map((r) => r.nombre))}. Cambiá las fechas, sacalos de la selección o pausá la otra oferta.`, 'PROMOCION_SUPERPUESTA');
  }

  /** El precio de oferta tiene que bajar el precio normal y la oferta no puede estar ya vencida. */
  private validar(precioNormal: string, precioPromocional: string, hasta: string | null, hoy: string): void {
    if (pesosACentavos(precioPromocional) >= pesosACentavos(precioNormal)) {
      throw datosInvalidos(`El precio de oferta tiene que ser menor al precio normal (${formatearPesos(precioNormal)}).`, [{ campo: 'precioPromocional', mensaje: 'Tiene que ser menor al precio normal' }]);
    }
    if (hasta !== null && hasta < hoy) throw datosInvalidos('La oferta ya venció: elegí una fecha de fin de hoy en adelante.', [{ campo: 'hasta', mensaje: 'La fecha de fin ya pasó' }]);
  }

  /** Un producto no puede tener dos ofertas activas en las mismas fechas (no se sabría cuál rige). */
  private async verificarSuperposicion(productoId: number, distribuidoraId: number, desde: string, hasta: string, ignorarId = 0): Promise<void> {
    const { rows } = await this.pool.query(
      'SELECT 1 FROM promociones WHERE distribuidora_id = $1 AND producto_id = $2 AND activa AND id <> $3 AND desde <= $5 AND hasta >= $4 LIMIT 1',
      [distribuidoraId, productoId, ignorarId, desde, hasta],
    );
    if (rows.length > 0) throw conflicto('Ese producto ya tiene otra oferta en esas fechas. Cambiá las fechas o pausá la otra.', 'PROMOCION_SUPERPUESTA');
  }
}
