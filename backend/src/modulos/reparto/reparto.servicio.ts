import type { Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { ErrorApp, noEncontrado } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { geocodificadorNulo, type Geocodificador } from '../../servicios/geocodificador.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { avisoEnCamino, avisoProximo, avisoQuitadoDelRecorrido, avisoRepartoDetenido, MOTIVO_QUITADO_DEL_RECORRIDO, MOTIVO_RECORRIDO_TERMINADO } from './reparto.avisos.js';

export interface ParadaDeReparto {
  pedidoId: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  /** Fecha de entrega prometida (null = a coordinar). Si es anterior al día del reparto, el pedido está atrasado. */
  fechaEntrega: string | null;
  /** Lugar de la parada en el recorrido (null = todavía sin ordenar). */
  orden: number | null;
  /** ¿Ya está en camino (el repartidor inició el recorrido con este pedido)? */
  salioAReparto: boolean;
  /** ¿El recorrido en el que va está en pausa? */
  pausada: boolean;
  comercio: {
    id: number;
    nombre: string;
    direccion: string | null;
    telefono: string | null;
    zona: string | null;
    ubicacion: { latitud: number; longitud: number } | null;
  };
}

export interface RepartoDelDia {
  fecha: string;
  salida: { latitud: number; longitud: number } | null;
  /** ¿Hay un recorrido en marcha (algún pedido preparado ya salió a reparto)? */
  iniciado: boolean;
  /** ¿Todos los pedidos en camino están en pausa? */
  enPausa: boolean;
  /** Preparados con entrega hasta ese día (los atrasados incluidos) y los entregados ese día. */
  paradas: ParadaDeReparto[];
}

export interface PedidoEnSeguimiento {
  pedidoId: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  orden: number | null;
  fechaEntrega: string | null;
  comercio: { id: number; nombre: string; zona: string | null; direccion: string | null };
}

export interface RecorridoDeRepartidor {
  repartidor: { id: number; nombre: string };
  /** En marcha, en pausa o terminó (entregó todo lo que había salido a repartir). */
  estado: 'en_marcha' | 'en_pausa' | 'termino';
  entregados: number;
  total: number;
  /** La próxima parada (el primer pedido que le falta entregar), si le queda alguna. */
  proxima: { pedidoId: number; comercio: string } | null;
  /** Sus pedidos de hoy, en el orden del recorrido. */
  pedidos: PedidoEnSeguimiento[];
}

/**
 * Dónde está un pedido en el reparto, contado desde el comercio: sin nombres ni datos de las otras paradas, solo cuántas
 * quedan antes de la suya.
 */
export interface SeguimientoDePedido {
  /** sin_reparto: todavía no salió · en_camino · proximo: es la que sigue · en_pausa · no_sale: se sacó del recorrido · entregado */
  situacion: 'sin_reparto' | 'en_camino' | 'proximo' | 'en_pausa' | 'no_sale' | 'entregado';
  /** Entregas ya hechas del recorrido de hoy. */
  entregadas: number;
  /** Paradas que faltan antes de este pedido. */
  paradasAntes: number;
  /** Por qué no sale (solo con `no_sale`). */
  motivo: string | null;
}

export interface SeguimientoDelReparto {
  fecha: string;
  /** Preparados hasta esa fecha que ningún repartidor tomó todavía. */
  sinSalir: PedidoEnSeguimiento[];
  repartidores: RecorridoDeRepartidor[];
}

interface FilaSeguimiento {
  pedido_id: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  orden_reparto: number | null;
  fecha_entrega: string | null;
  salio: Date | null;
  pausado: Date | null;
  repartidor_id: number | null;
  repartidor: string | null;
  comercio_id: number;
  nombre: string;
  direccion: string | null;
  zona: string | null;
}

interface FilaParada {
  pedido_id: number;
  numero: number;
  estado: 'preparado' | 'entregado';
  total: string;
  orden_reparto: number | null;
  fecha_entrega: string | null;
  salio: Date | null;
  pausado: Date | null;
  comercio_id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  zona: string | null;
  latitud: string | null;
  longitud: string | null;
}

const ORDEN = 'p.orden_reparto NULLS LAST, p.id';

/**
 * Reparto: los pedidos preparados para llevar (con su ubicación), el inicio del recorrido —que fija el orden de las
 * paradas y avisa a los comercios— y el aviso a la próxima parada a medida que se entrega. No usa el GPS: los avisos
 * salen de las acciones del repartidor (iniciar el recorrido y entregar cada pedido).
 */
export class ServicioReparto {
  constructor(
    private readonly pool: Pool,
    private readonly notificaciones: Notificador = notificadorNulo,
    private readonly geocodificador: Geocodificador = geocodificadorNulo,
  ) {}

  /**
   * Lo que hay para repartir hasta `fecha` (preparados, también los atrasados o sin fecha, menos los que ya lleva otro
   * repartidor) y lo ya entregado ese día.
   */
  async dia(actor: UsuarioAutenticado, fecha: string): Promise<RepartoDelDia> {
    const { rows } = await this.pool.query<FilaParada>(
      `SELECT p.id AS pedido_id, p.numero, p.estado, p.total, p.orden_reparto, p.fecha_entrega::text AS fecha_entrega, p.salio_a_reparto_en AS salio, p.reparto_pausado_en AS pausado,
              c.id AS comercio_id, c.nombre, c.direccion, c.telefono, z.nombre AS zona, c.latitud, c.longitud
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id
       WHERE p.distribuidora_id = $1
         AND ((p.estado = 'preparado' AND (p.fecha_entrega IS NULL OR p.fecha_entrega <= $2::date)
               -- Un pedido que ya lleva otro repartidor no aparece en esta lista.
               AND (p.salio_a_reparto_en IS NULL OR p.repartidor_id IS NULL OR p.repartidor_id = $3))
              OR (p.estado = 'entregado' AND p.fecha_entrega = $2::date))
       ORDER BY ${ORDEN}`,
      [actor.distribuidoraId, fecha, actor.id],
    );
    const paradas: ParadaDeReparto[] = rows.map((r) => ({
      pedidoId: r.pedido_id,
      numero: r.numero,
      estado: r.estado,
      total: r.total,
      fechaEntrega: r.fecha_entrega,
      orden: r.orden_reparto,
      salioAReparto: r.salio !== null,
      pausada: r.salio !== null && r.pausado !== null,
      comercio: {
        id: r.comercio_id,
        nombre: r.nombre,
        direccion: r.direccion,
        telefono: r.telefono,
        zona: r.zona,
        ubicacion: r.latitud !== null && r.longitud !== null ? { latitud: Number(r.latitud), longitud: Number(r.longitud) } : null,
      },
    }));
    const enCamino = rows.filter((r) => r.estado === 'preparado' && r.salio !== null);
    return { fecha, salida: await this.salida(actor.distribuidoraId), iniciado: enCamino.length > 0, enPausa: enCamino.length > 0 && enCamino.every((r) => r.pausado !== null), paradas };
  }

  /** En qué punto del recorrido está un pedido (lo ve el comercio dueño del pedido o el personal). */
  async deUnPedido(actor: UsuarioAutenticado, pedidoId: number): Promise<SeguimientoDePedido> {
    const comercioId = actor.rol === 'comercio' ? actor.comercioId : null;
    if (actor.rol === 'comercio' && !comercioId) throw noEncontrado('El pedido');
    const { rows } = await this.pool.query<{ estado: string; salio: Date | null; pausado: Date | null; orden: number | null; repartidor_id: number | null; detenido: Date | null; motivo: string | null }>(
      `SELECT estado, salio_a_reparto_en AS salio, reparto_pausado_en AS pausado, orden_reparto AS orden, repartidor_id, reparto_detenido_en AS detenido, reparto_detenido_motivo AS motivo
       FROM pedidos WHERE id = $1 AND distribuidora_id = $2${comercioId ? ' AND comercio_id = $3' : ''}`,
      comercioId ? [pedidoId, actor.distribuidoraId, comercioId] : [pedidoId, actor.distribuidoraId],
    );
    const p = rows[0];
    if (!p) throw noEncontrado('El pedido');
    const vacio = { entregadas: 0, paradasAntes: 0, motivo: null };
    if (p.estado === 'entregado') return { situacion: 'entregado', ...vacio };
    if (p.estado !== 'preparado') return { situacion: 'sin_reparto', ...vacio };
    if (p.salio === null || p.repartidor_id === null || p.orden === null) {
      return p.detenido !== null ? { situacion: 'no_sale', ...vacio, motivo: p.motivo } : { situacion: 'sin_reparto', ...vacio };
    }
    const { rows: cuenta } = await this.pool.query<{ entregadas: string; antes: string }>(
      `SELECT COUNT(*) FILTER (WHERE estado = 'entregado') AS entregadas, COUNT(*) FILTER (WHERE estado = 'preparado' AND orden_reparto < $3) AS antes
       FROM pedidos
       WHERE distribuidora_id = $1 AND repartidor_id = $2 AND salio_a_reparto_en IS NOT NULL
         AND (estado = 'preparado' OR (estado = 'entregado' AND (salio_a_reparto_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date))`,
      [actor.distribuidoraId, p.repartidor_id, p.orden],
    );
    const entregadas = Number(cuenta[0]?.entregadas ?? 0);
    const paradasAntes = Number(cuenta[0]?.antes ?? 0);
    const situacion = p.pausado !== null ? 'en_pausa' : paradasAntes === 0 ? 'proximo' : 'en_camino';
    return { situacion, entregadas, paradasAntes, motivo: null };
  }

  /**
   * Para quien coordina el reparto: quién salió a repartir hoy, si está en marcha o en pausa, cuántas entregas lleva y
   * cuáles son sus pedidos; y los pedidos preparados que todavía no tomó ningún repartidor.
   */
  async seguimiento(actor: UsuarioAutenticado, fecha: string): Promise<SeguimientoDelReparto> {
    const { rows } = await this.pool.query<FilaSeguimiento>(
      `SELECT p.id AS pedido_id, p.numero, p.estado, p.total, p.orden_reparto, p.fecha_entrega::text AS fecha_entrega, p.salio_a_reparto_en AS salio, p.reparto_pausado_en AS pausado,
              p.repartidor_id, u.nombre AS repartidor, c.id AS comercio_id, c.nombre, c.direccion, z.nombre AS zona
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id LEFT JOIN usuarios u ON u.id = p.repartidor_id
       WHERE p.distribuidora_id = $1
         AND (
           -- Lo que cada repartidor lleva (o ya entregó) en el recorrido del día.
           (p.repartidor_id IS NOT NULL AND p.salio_a_reparto_en IS NOT NULL
             AND (p.estado = 'preparado' OR (p.estado = 'entregado' AND ((p.salio_a_reparto_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = $2::date OR p.fecha_entrega = $2::date))))
           -- Lo que está preparado y nadie tomó todavía.
           OR (p.estado = 'preparado' AND p.salio_a_reparto_en IS NULL AND (p.fecha_entrega IS NULL OR p.fecha_entrega <= $2::date))
         )
       ORDER BY u.nombre NULLS LAST, ${ORDEN}`,
      [actor.distribuidoraId, fecha],
    );
    const aPedido = (r: FilaSeguimiento): PedidoEnSeguimiento => ({
      pedidoId: r.pedido_id,
      numero: r.numero,
      estado: r.estado,
      total: r.total,
      orden: r.orden_reparto,
      fechaEntrega: r.fecha_entrega,
      comercio: { id: r.comercio_id, nombre: r.nombre, zona: r.zona, direccion: r.direccion },
    });
    const sinSalir = rows.filter((r) => r.salio === null).map(aPedido);
    const porRepartidor = new Map<number, FilaSeguimiento[]>();
    for (const r of rows.filter((x) => x.salio !== null && x.repartidor_id !== null)) {
      const lista = porRepartidor.get(r.repartidor_id!) ?? [];
      lista.push(r);
      porRepartidor.set(r.repartidor_id!, lista);
    }
    const repartidores: RecorridoDeRepartidor[] = [...porRepartidor.values()].map((filas) => {
      const pendientes = filas.filter((f) => f.estado === 'preparado');
      const estado = pendientes.length === 0 ? 'termino' : pendientes.every((f) => f.pausado !== null) ? 'en_pausa' : 'en_marcha';
      const proxima = pendientes[0] ?? null;
      return {
        repartidor: { id: filas[0]!.repartidor_id!, nombre: filas[0]!.repartidor ?? 'Repartidor' },
        estado,
        entregados: filas.length - pendientes.length,
        total: filas.length,
        proxima: proxima ? { pedidoId: proxima.pedido_id, comercio: proxima.nombre } : null,
        pedidos: filas.map(aPedido),
      };
    });
    // Primero los que siguen repartiendo, después los que ya terminaron.
    repartidores.sort((a, b) => Number(a.estado === 'termino') - Number(b.estado === 'termino') || a.repartidor.nombre.localeCompare(b.repartidor.nombre));
    return { fecha, sinSalir, repartidores };
  }

  /**
   * Arranca (o retoma) el recorrido con los pedidos indicados, en ese orden. Guarda el orden de las paradas, marca como
   * «en camino» a las que todavía no lo estaban y avisa a sus comercios: «salió a reparto», y a la primera de la lista
   * que ya es la próxima. Los pedidos que el repartidor dejó afuera no se tocan ni se avisan. Con un solo pedido sirve
   * para ir directo a esa entrega.
   */
  async iniciar(actor: UsuarioAutenticado, pedidoIds: number[], ip: string | null): Promise<{ avisados: number }> {
    const aviso = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number; numero: number; comercio_id: number; salio: Date | null; proximo: Date | null }>(
        `SELECT id, numero, comercio_id, salio_a_reparto_en AS salio, proximo_avisado_en AS proximo
         FROM pedidos WHERE distribuidora_id = $1 AND estado = 'preparado' AND id = ANY($2::int[]) ORDER BY id FOR UPDATE`,
        [actor.distribuidoraId, pedidoIds],
      );
      if (rows.length !== pedidoIds.length) throw noEncontrado('Alguno de los pedidos (tienen que estar preparados)');
      const fila = new Map(rows.map((r) => [r.id, r]));
      await c.query(
        'UPDATE pedidos p SET orden_reparto = v.orden, repartidor_id = $4, reparto_pausado_en = NULL, reparto_detenido_en = NULL, reparto_detenido_motivo = NULL FROM (SELECT unnest($2::int[]) AS id, generate_series(1, $3::int) AS orden) v WHERE p.id = v.id AND p.distribuidora_id = $1',
        [actor.distribuidoraId, pedidoIds, pedidoIds.length, actor.id],
      );
      const nuevos = pedidoIds.filter((id) => fila.get(id)!.salio === null);
      if (nuevos.length > 0) await c.query('UPDATE pedidos SET salio_a_reparto_en = NOW() WHERE id = ANY($1::int[])', [nuevos]);
      // La próxima parada es la primera de la lista (si todavía no se le avisó).
      const proximo = fila.get(pedidoIds[0]!)!.proximo === null ? pedidoIds[0]! : null;
      if (proximo !== null) await c.query('UPDATE pedidos SET proximo_avisado_en = NOW() WHERE id = $1', [proximo]);
      return { fila, nuevos, proximo };
    });
    const a = (id: number) => ({ id, numero: aviso.fila.get(id)!.numero, comercioId: aviso.fila.get(id)!.comercio_id });
    for (const id of aviso.nuevos) await this.notificaciones.notificar(id === aviso.proximo ? avisoProximo(actor, a(id)) : avisoEnCamino(actor, a(id)));
    if (aviso.proximo !== null && !aviso.nuevos.includes(aviso.proximo)) await this.notificaciones.notificar(avisoProximo(actor, a(aviso.proximo)));
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.iniciar', entidad: 'reparto', datos: { paradas: pedidoIds.length, nuevas: aviso.nuevos.length }, ip });
    return { avisados: aviso.nuevos.length };
  }

  /**
   * Pone en pausa el recorrido de esos pedidos (por ejemplo, para un descanso). Mientras dura, entregar un pedido no avisa
   * a la próxima parada; al retomar (Iniciar de nuevo con los mismos pedidos) se le avisa a la que corresponda. No cambia
   * nada más: los pedidos siguen en camino, con su orden, y se pueden entregar igual.
   */
  async pausar(actor: UsuarioAutenticado, pedidoIds: number[], ip: string | null): Promise<{ pausados: number }> {
    const { rows } = await this.pool.query<{ id: number }>(
      "UPDATE pedidos SET reparto_pausado_en = NOW() WHERE distribuidora_id = $1 AND estado = 'preparado' AND salio_a_reparto_en IS NOT NULL AND reparto_pausado_en IS NULL AND id = ANY($2::int[]) RETURNING id",
      [actor.distribuidoraId, pedidoIds],
    );
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.pausar', entidad: 'reparto', datos: { paradas: rows.length }, ip });
    return { pausados: rows.length };
  }

  /**
   * Termina el recorrido de esos pedidos sin haberlos entregado: vuelven a «por repartir» (sin orden, sin avisos pendientes)
   * y se les avisa a sus comercios que el reparto se detuvo. Los ya entregados no se tocan.
   */
  async terminar(actor: UsuarioAutenticado, pedidoIds: number[], ip: string | null): Promise<{ detenidos: number }> {
    const detenidos = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number; numero: number; comercio_id: number }>(
        "SELECT id, numero, comercio_id FROM pedidos WHERE distribuidora_id = $1 AND estado = 'preparado' AND salio_a_reparto_en IS NOT NULL AND id = ANY($2::int[]) ORDER BY id FOR UPDATE",
        [actor.distribuidoraId, pedidoIds],
      );
      if (rows.length > 0) {
        await c.query('UPDATE pedidos SET salio_a_reparto_en = NULL, proximo_avisado_en = NULL, reparto_pausado_en = NULL, orden_reparto = NULL, repartidor_id = NULL, reparto_detenido_en = NOW(), reparto_detenido_motivo = $2 WHERE id = ANY($1::int[])', [rows.map((r) => r.id), MOTIVO_RECORRIDO_TERMINADO]);
      }
      return rows;
    });
    for (const r of detenidos) await this.notificaciones.notificar(avisoRepartoDetenido(actor, { id: r.id, numero: r.numero, comercioId: r.comercio_id }));
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.terminar', entidad: 'reparto', datos: { paradas: detenidos.length }, ip });
    return { detenidos: detenidos.length };
  }

  /**
   * Cambia el orden de las paradas de un recorrido en marcha (por ejemplo, durante una pausa). Solo mueve el orden: no
   * cambia la pausa ni avisa a nadie; al retomar, se le avisa a la que quede primera si todavía no sabía que era la próxima.
   */
  async ordenar(actor: UsuarioAutenticado, pedidoIds: number[], ip: string | null): Promise<{ ordenados: number }> {
    await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number }>(
        "SELECT id FROM pedidos WHERE distribuidora_id = $1 AND estado = 'preparado' AND salio_a_reparto_en IS NOT NULL AND repartidor_id = $2 AND id = ANY($3::int[]) ORDER BY id FOR UPDATE",
        [actor.distribuidoraId, actor.id, pedidoIds],
      );
      if (rows.length !== pedidoIds.length) throw noEncontrado('Alguno de los pedidos de tu recorrido');
      await c.query(
        'UPDATE pedidos p SET orden_reparto = v.orden FROM (SELECT unnest($2::int[]) AS id, generate_series(1, $3::int) AS orden) v WHERE p.id = v.id AND p.distribuidora_id = $1',
        [actor.distribuidoraId, pedidoIds, pedidoIds.length],
      );
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.ordenar', entidad: 'reparto', datos: { paradas: pedidoIds.length }, ip });
    return { ordenados: pedidoIds.length };
  }

  /**
   * Saca un pedido del recorrido en marcha: vuelve a «por repartir» (sin orden ni avisos pendientes) y se le avisa a su
   * comercio que no sale por ahora. El resto del recorrido sigue igual.
   */
  async quitar(actor: UsuarioAutenticado, pedidoId: number, ip: string | null): Promise<{ quitados: number }> {
    const fila = await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ id: number; numero: number; comercio_id: number }>(
        "SELECT id, numero, comercio_id FROM pedidos WHERE id = $1 AND distribuidora_id = $2 AND estado = 'preparado' AND salio_a_reparto_en IS NOT NULL AND repartidor_id = $3 FOR UPDATE",
        [pedidoId, actor.distribuidoraId, actor.id],
      );
      if (!rows[0]) throw noEncontrado('Ese pedido en tu recorrido');
      await c.query('UPDATE pedidos SET salio_a_reparto_en = NULL, proximo_avisado_en = NULL, reparto_pausado_en = NULL, orden_reparto = NULL, repartidor_id = NULL, reparto_detenido_en = NOW(), reparto_detenido_motivo = $2 WHERE id = $1', [pedidoId, MOTIVO_QUITADO_DEL_RECORRIDO]);
      return rows[0];
    });
    await this.notificaciones.notificar(avisoQuitadoDelRecorrido(actor, { id: fila.id, numero: fila.numero, comercioId: fila.comercio_id }));
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.quitar', entidad: 'pedido', entidadId: pedidoId, ip });
    return { quitados: 1 };
  }

  /** Punto de salida del reparto (el depósito): lo fija una persona en el mapa. */
  async fijarSalida(actor: UsuarioAutenticado, latitud: number, longitud: number, ip: string | null): Promise<{ latitud: number; longitud: number }> {
    await this.pool.query('UPDATE distribuidoras SET latitud = $2, longitud = $3 WHERE id = $1', [actor.distribuidoraId, latitud, longitud]);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'reparto.salida', entidad: 'distribuidora', entidadId: actor.distribuidoraId, datos: { latitud, longitud }, ip });
    return { latitud, longitud };
  }

  /**
   * Busca el punto de salida por una dirección: la indicada (que queda guardada como dirección del depósito), o la ya
   * guardada, o el domicilio comercial de la distribuidora. `direccion` en null borra la guardada y vuelve al domicilio comercial.
   */
  async ubicarSalida(actor: UsuarioAutenticado, ip: string | null, direccion?: string | null): Promise<{ latitud: number; longitud: number }> {
    const { rows } = await this.pool.query<{ domicilio: string | null; domicilio_deposito: string | null }>('SELECT domicilio, domicilio_deposito FROM distribuidoras WHERE id = $1', [actor.distribuidoraId]);
    const propia = direccion === undefined ? (rows[0]?.domicilio_deposito ?? null) : direccion;
    const domicilio = propia ?? rows[0]?.domicilio;
    if (!domicilio) throw new ErrorApp(422, 'SIN_DIRECCION', 'La distribuidora no tiene domicilio cargado (se completa en Facturación → Datos del emisor). También podés fijar el punto a mano en el mapa.');
    if (!this.geocodificador.disponible) throw new ErrorApp(503, 'MAPAS_NO_CONFIGURADO', 'Falta configurar la clave de Google Maps en el servidor.');
    let punto;
    try {
      punto = await this.geocodificador.buscar(domicilio);
    } catch {
      throw new ErrorApp(502, 'MAPAS_NO_DISPONIBLE', 'Google Maps no respondió. Probá de nuevo en un rato.');
    }
    if (!punto) throw new ErrorApp(422, 'DIRECCION_NO_ENCONTRADA', 'No encontramos ese domicilio en el mapa. Fijá el punto a mano.');
    if (direccion !== undefined) await this.pool.query('UPDATE distribuidoras SET domicilio_deposito = $2 WHERE id = $1', [actor.distribuidoraId, direccion]);
    return this.fijarSalida(actor, punto.latitud, punto.longitud, ip);
  }

  private async salida(distribuidoraId: number): Promise<{ latitud: number; longitud: number } | null> {
    const { rows } = await this.pool.query<{ latitud: string | null; longitud: string | null }>('SELECT latitud, longitud FROM distribuidoras WHERE id = $1', [distribuidoraId]);
    return rows[0]?.latitud != null && rows[0]?.longitud != null ? { latitud: Number(rows[0].latitud), longitud: Number(rows[0].longitud) } : null;
  }
}

/**
 * Después de entregar un pedido: se le avisa al comercio de la próxima parada del recorrido en marcha (la que sigue en el
 * orden, ya en camino) que es el próximo. Cada comercio recibe este aviso una sola vez.
 */
export async function avisarProximaParada(pool: Pool, notificaciones: Notificador, actor: UsuarioAutenticado, pedidoEntregadoId: number): Promise<void> {
  // Solo si el pedido entregado iba en un recorrido: se avisa a la próxima parada de ESE recorrido (el del mismo repartidor)
  // y solo si no está en pausa.
  const { rows } = await pool.query<{ id: number; numero: number; comercio_id: number }>(
    `UPDATE pedidos SET proximo_avisado_en = NOW()
     WHERE id = (
       SELECT p.id FROM pedidos p
       WHERE p.distribuidora_id = $1 AND p.estado = 'preparado' AND p.salio_a_reparto_en IS NOT NULL AND p.proximo_avisado_en IS NULL
         AND p.reparto_pausado_en IS NULL
         AND p.repartidor_id = (SELECT repartidor_id FROM pedidos WHERE id = $2 AND distribuidora_id = $1)
       ORDER BY ${ORDEN} LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, numero, comercio_id`,
    [actor.distribuidoraId, pedidoEntregadoId],
  );
  const siguiente = rows[0];
  if (siguiente) await notificaciones.notificar(avisoProximo(actor, { id: siguiente.id, numero: siguiente.numero, comercioId: siguiente.comercio_id }));
}
