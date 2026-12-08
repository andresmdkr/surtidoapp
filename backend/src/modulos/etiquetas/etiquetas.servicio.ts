import { z } from 'zod';
import type { Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { conflicto, noEncontrado } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { esquemaIdNumerico } from '../../utilidades/esquemas.js';

export const esquemaEtiqueta = z.object({
  nombre: z.string({ required_error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre es muy corto').max(40, 'El nombre es muy largo (máximo 40 letras)'),
});

/** Agregar y/o quitar productos de una etiqueta en una sola operación. */
export const esquemaProductosDeEtiqueta = z
  .object({
    agregar: z.array(esquemaIdNumerico).max(500).default([]),
    quitar: z.array(esquemaIdNumerico).max(500).default([]),
  })
  .strict()
  .refine((d) => d.agregar.length + d.quitar.length > 0, 'No hay nada para cambiar');

export interface Etiqueta {
  id: number;
  nombre: string;
  /** Productos activos que la tienen (los que se pueden poner en oferta o vender). */
  cantidadProductos: number;
}

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;

/** Etiquetas de productos de una distribuidora. */
export class ServicioEtiquetas {
  constructor(private readonly pool: Pool) {}

  async listar(actor: UsuarioAutenticado): Promise<Etiqueta[]> {
    const { rows } = await this.pool.query<{ id: number; nombre: string; cantidad: string }>(
      `SELECT e.id, e.nombre, COUNT(p.id) AS cantidad
       FROM etiquetas e
       LEFT JOIN producto_etiquetas pe ON pe.etiqueta_id = e.id
       LEFT JOIN productos p ON p.id = pe.producto_id AND p.activo
       WHERE e.distribuidora_id = $1
       GROUP BY e.id ORDER BY LOWER(e.nombre)`,
      [actor.distribuidoraId],
    );
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, cantidadProductos: Number(r.cantidad) }));
  }

  async crear(actor: UsuarioAutenticado, nombre: string, ip: string | null): Promise<Etiqueta> {
    try {
      const { rows } = await this.pool.query<{ id: number }>('INSERT INTO etiquetas (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id', [actor.distribuidoraId, nombre]);
      const id = rows[0]!.id;
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'etiqueta.crear', entidad: 'etiqueta', entidadId: id, datos: { nombre }, ip });
      return { id, nombre, cantidadProductos: 0 };
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una etiqueta con ese nombre', 'ETIQUETA_EN_USO');
      throw error;
    }
  }

  async renombrar(actor: UsuarioAutenticado, id: number, nombre: string, ip: string | null): Promise<Etiqueta> {
    try {
      const { rowCount } = await this.pool.query('UPDATE etiquetas SET nombre = $3 WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId, nombre]);
      if (!rowCount) throw noEncontrado('La etiqueta');
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una etiqueta con ese nombre', 'ETIQUETA_EN_USO');
      throw error;
    }
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'etiqueta.renombrar', entidad: 'etiqueta', entidadId: id, datos: { nombre }, ip });
    return (await this.listar(actor)).find((e) => e.id === id)!;
  }

  /** Borra la etiqueta (los productos quedan como estaban, solo sin ella). */
  async eliminar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<void> {
    const { rowCount } = await this.pool.query('DELETE FROM etiquetas WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
    if (!rowCount) throw noEncontrado('La etiqueta');
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'etiqueta.eliminar', entidad: 'etiqueta', entidadId: id, ip });
  }

  /** Pone o saca la etiqueta a varios productos de una vez. */
  async modificarProductos(actor: UsuarioAutenticado, id: number, d: z.infer<typeof esquemaProductosDeEtiqueta>, ip: string | null): Promise<Etiqueta> {
    await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query('SELECT 1 FROM etiquetas WHERE id = $1 AND distribuidora_id = $2 FOR UPDATE', [id, actor.distribuidoraId]);
      if (rows.length === 0) throw noEncontrado('La etiqueta');
      const ids = [...new Set([...d.agregar, ...d.quitar])];
      const { rows: productos } = await c.query('SELECT 1 FROM productos WHERE distribuidora_id = $1 AND id = ANY($2::int[])', [actor.distribuidoraId, ids]);
      if (productos.length !== ids.length) throw noEncontrado('Alguno de los productos');
      if (d.quitar.length > 0) await c.query('DELETE FROM producto_etiquetas WHERE etiqueta_id = $1 AND producto_id = ANY($2::int[])', [id, d.quitar]);
      if (d.agregar.length > 0) {
        await c.query(
          'INSERT INTO producto_etiquetas (distribuidora_id, producto_id, etiqueta_id) SELECT $1, p, $2 FROM unnest($3::int[]) AS p ON CONFLICT DO NOTHING',
          [actor.distribuidoraId, id, [...new Set(d.agregar)]],
        );
      }
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'etiqueta.productos', entidad: 'etiqueta', entidadId: id, datos: { agregados: d.agregar.length, quitados: d.quitar.length }, ip });
    return (await this.listar(actor)).find((e) => e.id === id)!;
  }
}
