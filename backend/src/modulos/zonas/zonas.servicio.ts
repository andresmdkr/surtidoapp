import { z } from 'zod';
import type { Pool } from '../../db/pool.js';
import { conflicto, noEncontrado } from '../../errores.js';
import { proximaFechaDeEntrega } from '../../dominio/entregas.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';

export const esquemaZona = z.object({
  nombre: z.string({ required_error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre es muy corto').max(60, 'El nombre es muy largo'),
  /** Días de entrega ISO: 1 = lunes … 7 = domingo. */
  diasEntrega: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'Elegí al menos un día de entrega')
    .max(7)
    .transform((dias) => [...new Set(dias)].sort((a, b) => a - b)),
});

export type DatosZona = z.infer<typeof esquemaZona>;

export interface Zona {
  id: number;
  nombre: string;
  diasEntrega: number[];
  /** Primer día de reparto posterior a hoy ('aaaa-mm-dd'). */
  proximaEntrega: string | null;
  cantidadComercios: number;
}

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;

export class ServicioZonas {
  constructor(private readonly pool: Pool) {}

  async listar(actor: UsuarioAutenticado): Promise<Zona[]> {
    const { rows } = await this.pool.query(
      `SELECT z.id, z.nombre, z.dias_entrega, COUNT(c.id) FILTER (WHERE c.activo) AS comercios
       FROM zonas z LEFT JOIN comercios c ON c.zona_id = z.id AND c.distribuidora_id = z.distribuidora_id
       WHERE z.distribuidora_id = $1
       GROUP BY z.id ORDER BY z.nombre`,
      [actor.distribuidoraId],
    );
    const hoy = hoyArgentina(new Date());
    return rows.map((r) => {
      const dias = (r.dias_entrega as number[]).map(Number);
      return { id: r.id, nombre: r.nombre, diasEntrega: dias, proximaEntrega: proximaFechaDeEntrega(dias, hoy), cantidadComercios: Number(r.comercios) };
    });
  }

  async crear(actor: UsuarioAutenticado, datos: DatosZona, ip: string | null): Promise<Zona> {
    try {
      const { rows } = await this.pool.query<{ id: number }>(
        'INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, $2, $3) RETURNING id',
        [actor.distribuidoraId, datos.nombre, datos.diasEntrega],
      );
      const id = rows[0]!.id;
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'zona.crear', entidad: 'zona', entidadId: id, datos: { ...datos }, ip });
      return this.obtener(actor, id);
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una zona con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
  }

  async editar(actor: UsuarioAutenticado, id: number, datos: DatosZona, ip: string | null): Promise<Zona> {
    try {
      const { rowCount } = await this.pool.query('UPDATE zonas SET nombre = $3, dias_entrega = $4 WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId, datos.nombre, datos.diasEntrega]);
      if (!rowCount) throw noEncontrado('La zona');
    } catch (error) {
      if (codigoPg(error) === '23505') throw conflicto('Ya existe una zona con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'zona.editar', entidad: 'zona', entidadId: id, datos: { ...datos }, ip });
    return this.obtener(actor, id);
  }

  /** Solo se puede eliminar una zona sin comercios (la base lo garantiza con la clave foránea). */
  async eliminar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<void> {
    try {
      const { rowCount } = await this.pool.query('DELETE FROM zonas WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
      if (!rowCount) throw noEncontrado('La zona');
    } catch (error) {
      if (codigoPg(error) === '23503') throw conflicto('La zona tiene comercios asignados. Pasalos a otra zona antes de eliminarla.', 'ZONA_CON_COMERCIOS');
      throw error;
    }
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'zona.eliminar', entidad: 'zona', entidadId: id, ip });
  }

  private async obtener(actor: UsuarioAutenticado, id: number): Promise<Zona> {
    const zona = (await this.listar(actor)).find((z) => z.id === id);
    if (!zona) throw noEncontrado('La zona');
    return zona;
  }
}
