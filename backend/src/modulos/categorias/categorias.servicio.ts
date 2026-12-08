import { z } from 'zod';
import type { Pool } from '../../db/pool.js';
import { conflicto, noEncontrado } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';

export const esquemaCategoria = z.object({
  nombre: z.string({ required_error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre es muy corto').max(60, 'El nombre es muy largo'),
});

export interface Categoria {
  id: number;
  nombre: string;
  cantidadProductos: number;
}

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;

export class ServicioCategorias {
  constructor(private readonly pool: Pool) {}

  async listar(actor: UsuarioAutenticado): Promise<Categoria[]> {
    const { rows } = await this.pool.query(
      `SELECT c.id, c.nombre, COUNT(p.id) AS cantidad
       FROM categorias c
       LEFT JOIN productos p ON p.categoria_id = c.id AND p.distribuidora_id = c.distribuidora_id
       WHERE c.distribuidora_id = $1
       GROUP BY c.id ORDER BY c.nombre`,
      [actor.distribuidoraId],
    );
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, cantidadProductos: Number(r.cantidad) }));
  }

  async crear(actor: UsuarioAutenticado, nombre: string, ip: string | null): Promise<Categoria> {
    try {
      const { rows } = await this.pool.query<{ id: number }>(
        'INSERT INTO categorias (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id',
        [actor.distribuidoraId, nombre],
      );
      const id = rows[0]!.id;
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'categoria.crear', entidad: 'categoria', entidadId: id, datos: { nombre }, ip });
      return { id, nombre, cantidadProductos: 0 };
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una categoría con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
  }

  async renombrar(actor: UsuarioAutenticado, id: number, nombre: string, ip: string | null): Promise<void> {
    try {
      const { rowCount } = await this.pool.query('UPDATE categorias SET nombre = $3 WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId, nombre]);
      if (!rowCount) throw noEncontrado('La categoría');
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'categoria.renombrar', entidad: 'categoria', entidadId: id, datos: { nombre }, ip });
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una categoría con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
  }

  /** Solo se puede eliminar una categoría sin productos (la base lo garantiza con la clave foránea). */
  async eliminar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<void> {
    try {
      const { rowCount } = await this.pool.query('DELETE FROM categorias WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
      if (!rowCount) throw noEncontrado('La categoría');
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'categoria.eliminar', entidad: 'categoria', entidadId: id, ip });
    } catch (error) {
      if (codigoPg(error) === '23503') {
        throw conflicto('La categoría tiene productos. Pasalos a otra categoría antes de eliminarla.', 'CATEGORIA_CON_PRODUCTOS');
      }
      throw error;
    }
  }
}
