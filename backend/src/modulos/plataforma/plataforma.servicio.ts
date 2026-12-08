import { crearDistribuidora } from '../../db/nueva-distribuidora.js';
import { enTransaccion, type Cliente, type Pool } from '../../db/pool.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import { conflicto, datosInvalidos, noEncontrado } from '../../errores.js';
import { generarPasswordTemporal, hashearPassword } from '../../seguridad/contrasenas.js';
import type { ControlDeServicio } from '../../seguridad/servicio-activo.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import type { Notificador } from '../../servicios/notificaciones.js';
import type { TiempoReal } from '../../servicios/tiempo-real.js';
import { formatearImporte } from '../../utilidades/formato.js';
import { armarPagina, type Pagina } from '../../utilidades/esquemas.js';
import type { z } from 'zod';
import type { esquemaFiltroCobros, esquemaFiltroDistribuidoras, DatosNuevaDistribuidora, DatosPlan, DatosSuscripcion } from './plataforma.esquemas.js';

export type EstadoServicio = 'activa' | 'suspendida' | 'baja';

export interface Plan {
  id: number;
  nombre: string;
  descripcion: string | null;
  precioMensual: string;
  activo: boolean;
  distribuidoras: number;
}

export interface CobroServicio {
  id: number;
  distribuidoraId: number;
  distribuidora: string;
  periodo: string;
  concepto: string;
  importe: string;
  emitidoEn: string;
  fechaVencimiento: string;
  /** `vencido` es un estado derivado: pendiente con la fecha de vencimiento pasada. */
  estado: 'pendiente' | 'pagado' | 'anulado' | 'vencido';
  diasDeAtraso: number;
  pagadoEn: string | null;
  medioPago: string | null;
  referencia: string | null;
  anuladoMotivo: string | null;
}

export interface Cumplimiento {
  /** Cuotas que ya debían estar pagas (vencidas o pagadas). */
  cuotas: number;
  pagadasATermino: number;
  pagadasConDemora: number;
  impagas: number;
  /** % de cuotas pagadas a término (null si todavía no hubo ninguna). */
  porcentaje: number | null;
  /** Demora promedio, en días, de las cuotas pagadas fuera de término. */
  demoraPromedioDias: number;
  importeVencido: string;
  diasDeAtrasoMaximo: number;
}

export interface ResumenDistribuidora {
  id: number;
  nombre: string;
  cuit: string | null;
  estado: EstadoServicio;
  estadoMotivo: string | null;
  estadoCambiadoEn: string | null;
  plan: { id: number; nombre: string } | null;
  precioMensual: string | null;
  diaVencimiento: number;
  servicioDesde: string;
  adminEmail: string | null;
  comercios: number;
  pedidosMes: number;
  ultimoAcceso: string | null;
  cumplimiento: Cumplimiento;
}

const aFecha = (valor: unknown): string | null => (valor instanceof Date ? valor.toISOString().slice(0, 10) : valor ? String(valor).slice(0, 10) : null);
const aIso = (valor: unknown): string | null => (valor instanceof Date ? valor.toISOString() : valor ? String(valor) : null);
const periodoDe = (fecha: string): string => fecha.slice(0, 7);
const nombreDelMes = (periodo: string): string => `${periodo.slice(5, 7)}/${periodo.slice(0, 4)}`;

/** Fecha de vencimiento de la cuota de un período: el día pactado de ese mismo mes. */
export const fechaDeVencimiento = (periodo: string, dia: number): string => `${periodo}-${String(dia).padStart(2, '0')}`;

/**
 * Lo que hace el dueño de SurtidoAPP: dar de alta distribuidoras clientes, cobrarles el servicio todos los meses,
 * seguir si cumplen con los pagos y suspender o dar de baja el acceso. Nunca toca datos de negocio de una distribuidora
 * (pedidos, comercios, productos): solo ve totales.
 */
export class ServicioPlataforma {
  constructor(
    private readonly pool: Pool,
    private readonly control: ControlDeServicio,
    private readonly tiempoReal: TiempoReal,
    private readonly notificaciones: Notificador,
  ) {}

  // ---------------------------------------------------------------- planes
  async listarPlanes(): Promise<Plan[]> {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.nombre, p.descripcion, p.precio_mensual, p.activo,
              (SELECT COUNT(*) FROM distribuidoras d WHERE d.plan_id = p.id AND NOT d.es_plataforma AND d.estado <> 'baja') AS distribuidoras
       FROM planes p ORDER BY p.activo DESC, p.precio_mensual, p.nombre`,
    );
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, descripcion: r.descripcion, precioMensual: r.precio_mensual, activo: r.activo, distribuidoras: Number(r.distribuidoras) }));
  }

  async crearPlan(actor: UsuarioAutenticado, datos: DatosPlan, ip: string | null): Promise<Plan> {
    try {
      const { rows } = await this.pool.query<{ id: number }>('INSERT INTO planes (nombre, descripcion, precio_mensual, activo) VALUES ($1, $2, $3, $4) RETURNING id', [datos.nombre, datos.descripcion ?? null, datos.precioMensual, datos.activo]);
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plan.crear', entidad: 'plan', entidadId: rows[0]!.id, datos: { ...datos }, ip });
      return await this.obtenerPlan(rows[0]!.id);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflicto('Ya existe un plan con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
  }

  async editarPlan(actor: UsuarioAutenticado, id: number, datos: DatosPlan, ip: string | null): Promise<Plan> {
    try {
      const { rowCount } = await this.pool.query('UPDATE planes SET nombre = $2, descripcion = $3, precio_mensual = $4, activo = $5 WHERE id = $1', [id, datos.nombre, datos.descripcion ?? null, datos.precioMensual, datos.activo]);
      if (!rowCount) throw noEncontrado('El plan');
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflicto('Ya existe un plan con ese nombre', 'NOMBRE_EN_USO');
      throw error;
    }
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plan.editar', entidad: 'plan', entidadId: id, datos: { ...datos }, ip });
    return this.obtenerPlan(id);
  }

  private async obtenerPlan(id: number): Promise<Plan> {
    const plan = (await this.listarPlanes()).find((p) => p.id === id);
    if (!plan) throw noEncontrado('El plan');
    return plan;
  }

  // ---------------------------------------------------------------- distribuidoras
  async listarDistribuidoras(filtros: z.infer<typeof esquemaFiltroDistribuidoras>): Promise<ResumenDistribuidora[]> {
    const { rows } = await this.pool.query<{ id: number }>(
      `SELECT id FROM distribuidoras
       WHERE NOT es_plataforma AND ($1::text IS NULL OR estado = $1) AND ($2::text IS NULL OR nombre ILIKE '%' || $2 || '%' OR cuit ILIKE '%' || $2 || '%')
       ORDER BY nombre`,
      [filtros.estado ?? null, filtros.buscar ?? null],
    );
    return this.resumenes(rows.map((r) => r.id));
  }

  async obtenerDistribuidora(id: number): Promise<ResumenDistribuidora & { razonSocial: string | null; condicionIva: string | null; domicilio: string | null; puntoVenta: number | null; ambienteArca: string; delegacionVerificadaEn: string | null; creadoEn: string; cobros: CobroServicio[] }> {
    const { rows } = await this.pool.query('SELECT razon_social, condicion_iva, domicilio, punto_venta, ambiente_arca, arca_delegacion_verificada_en, creado_en FROM distribuidoras WHERE id = $1 AND NOT es_plataforma', [id]);
    const d = rows[0];
    if (!d) throw noEncontrado('La distribuidora');
    const [resumen] = await this.resumenes([id]);
    const cobros = await this.consultarCobros({ distribuidoraId: id }, 1, 100);
    return {
      ...resumen!,
      razonSocial: d.razon_social,
      condicionIva: d.condicion_iva,
      domicilio: d.domicilio,
      puntoVenta: d.punto_venta,
      ambienteArca: d.ambiente_arca,
      delegacionVerificadaEn: aIso(d.arca_delegacion_verificada_en),
      creadoEn: aIso(d.creado_en)!,
      cobros: cobros.datos,
    };
  }

  private async resumenes(ids: number[]): Promise<ResumenDistribuidora[]> {
    if (ids.length === 0) return [];
    const hoy = hoyArgentina(new Date());
    const { rows } = await this.pool.query(
      `SELECT d.id, d.nombre, d.cuit, d.estado, d.estado_motivo, d.estado_cambiado_en, d.plan_id, p.nombre AS plan_nombre, d.precio_mensual,
              d.dia_vencimiento, d.servicio_desde,
              (SELECT u.email::text FROM usuarios u WHERE u.distribuidora_id = d.id AND u.rol = 'admin' ORDER BY u.id LIMIT 1) AS admin_email,
              (SELECT MAX(u.ultimo_acceso_en) FROM usuarios u WHERE u.distribuidora_id = d.id) AS ultimo_acceso,
              (SELECT COUNT(*) FROM comercios c WHERE c.distribuidora_id = d.id AND c.activo) AS comercios,
              (SELECT COUNT(*) FROM pedidos pe WHERE pe.distribuidora_id = d.id AND pe.estado <> 'cancelado' AND pe.creado_en >= date_trunc('month', NOW())) AS pedidos_mes
       FROM distribuidoras d LEFT JOIN planes p ON p.id = d.plan_id
       WHERE d.id = ANY($1::int[]) ORDER BY d.nombre`,
      [ids],
    );
    const cumplimientos = await this.cumplimientos(ids, hoy);
    return rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      cuit: r.cuit,
      estado: r.estado,
      estadoMotivo: r.estado_motivo,
      estadoCambiadoEn: aIso(r.estado_cambiado_en),
      plan: r.plan_id ? { id: r.plan_id, nombre: r.plan_nombre } : null,
      precioMensual: r.precio_mensual,
      diaVencimiento: r.dia_vencimiento,
      servicioDesde: aFecha(r.servicio_desde)!,
      adminEmail: r.admin_email,
      comercios: Number(r.comercios),
      pedidosMes: Number(r.pedidos_mes),
      ultimoAcceso: aIso(r.ultimo_acceso),
      cumplimiento: cumplimientos.get(r.id) ?? cumplimientoVacio(),
    }));
  }

  /** Cumplimiento de pagos: qué proporción de las cuotas que ya vencieron se pagó a término, y cuánto se debe. */
  private async cumplimientos(ids: number[], hoy: string): Promise<Map<number, Cumplimiento>> {
    const { rows } = await this.pool.query(
      `SELECT distribuidora_id,
              COUNT(*) AS cuotas,
              COUNT(*) FILTER (WHERE estado = 'pagado' AND (pagado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date <= fecha_vencimiento) AS a_termino,
              COUNT(*) FILTER (WHERE estado = 'pagado' AND (pagado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date > fecha_vencimiento) AS con_demora,
              COUNT(*) FILTER (WHERE estado = 'pendiente') AS impagas,
              COALESCE(AVG(((pagado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date - fecha_vencimiento)) FILTER (WHERE estado = 'pagado' AND (pagado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date > fecha_vencimiento), 0) AS demora_promedio,
              COALESCE(SUM(importe) FILTER (WHERE estado = 'pendiente'), 0) AS importe_vencido,
              COALESCE(MAX($2::date - fecha_vencimiento) FILTER (WHERE estado = 'pendiente'), 0) AS atraso_maximo
       FROM cobros_plataforma
       WHERE distribuidora_id = ANY($1::int[]) AND estado <> 'anulado' AND (estado = 'pagado' OR fecha_vencimiento < $2::date)
       GROUP BY distribuidora_id`,
      [ids, hoy],
    );
    return new Map(
      rows.map((r) => {
        const cuotas = Number(r.cuotas);
        const aTermino = Number(r.a_termino);
        return [r.distribuidora_id, { cuotas, pagadasATermino: aTermino, pagadasConDemora: Number(r.con_demora), impagas: Number(r.impagas), porcentaje: cuotas > 0 ? Math.round((aTermino / cuotas) * 100) : null, demoraPromedioDias: Math.round(Number(r.demora_promedio)), importeVencido: String(r.importe_vencido), diasDeAtrasoMaximo: Number(r.atraso_maximo) }];
      }),
    );
  }

  /** Alta de una distribuidora cliente con su administrador y su suscripción. La contraseña temporal se muestra una sola vez. */
  async crearDistribuidora(actor: UsuarioAutenticado, datos: DatosNuevaDistribuidora, ip: string | null): Promise<{ distribuidora: ResumenDistribuidora; admin: { email: string; passwordTemporal: string } }> {
    let precio = datos.precioMensual ?? null;
    if (datos.planId) {
      const { rows } = await this.pool.query<{ precio_mensual: string; activo: boolean }>('SELECT precio_mensual, activo FROM planes WHERE id = $1', [datos.planId]);
      if (!rows[0]) throw datosInvalidos('El plan elegido no existe');
      if (!rows[0].activo) throw datosInvalidos('El plan elegido está dado de baja');
      precio ??= rows[0].precio_mensual;
    }
    let creada;
    try {
      creada = await crearDistribuidora(this.pool, {
        nombre: datos.nombre,
        razonSocial: datos.razonSocial ?? null,
        cuit: datos.cuit ?? null,
        condicionIva: datos.condicionIva ?? null,
        domicilio: datos.domicilio ?? null,
        puntoVenta: datos.puntoVenta ?? null,
        admin: datos.admin,
      });
    } catch (error) {
      // Los errores de validación del alta (CUIT, email repetido…) se devuelven como datos inválidos.
      throw datosInvalidos((error as Error).message);
    }
    await this.pool.query('UPDATE distribuidoras SET plan_id = $2, precio_mensual = $3, dia_vencimiento = $4, servicio_desde = CURRENT_DATE WHERE id = $1', [creada.distribuidoraId, datos.planId ?? null, precio, datos.diaVencimiento]);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.distribuidora_crear', entidad: 'distribuidora', entidadId: creada.distribuidoraId, datos: { nombre: datos.nombre, planId: datos.planId ?? null, precio }, ip });
    await this.generarCobros(hoyArgentina(new Date()));
    const [distribuidora] = await this.resumenes([creada.distribuidoraId]);
    return { distribuidora: distribuidora!, admin: { email: creada.adminEmail, passwordTemporal: creada.passwordTemporal } };
  }

  async editarSuscripcion(actor: UsuarioAutenticado, id: number, datos: DatosSuscripcion, ip: string | null): Promise<ResumenDistribuidora> {
    if (datos.planId) {
      const { rows } = await this.pool.query('SELECT 1 FROM planes WHERE id = $1', [datos.planId]);
      if (rows.length === 0) throw datosInvalidos('El plan elegido no existe');
    }
    const { rowCount } = await this.pool.query('UPDATE distribuidoras SET plan_id = $2, precio_mensual = $3, dia_vencimiento = $4 WHERE id = $1 AND NOT es_plataforma', [id, datos.planId, datos.precioMensual, datos.diaVencimiento]);
    if (!rowCount) throw noEncontrado('La distribuidora');
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.suscripcion_editar', entidad: 'distribuidora', entidadId: id, datos: { ...datos }, ip });
    return (await this.resumenes([id]))[0]!;
  }

  /**
   * Suspende, da de baja o reactiva una distribuidora. Al suspenderla o darla de baja se corta al instante el acceso de todos sus
   * usuarios (peticiones, conexiones en tiempo real, renovación de sesión e ingreso); sus datos se conservan. Las sesiones
   * se cierran del todo la próxima vez que intenten renovarse, y por eso ven el motivo en lugar de un error genérico.
   */
  async cambiarEstado(actor: UsuarioAutenticado, id: number, estado: EstadoServicio, motivo: string | null | undefined, ip: string | null): Promise<ResumenDistribuidora> {
    if (estado !== 'activa' && !motivo) throw datosInvalidos('Indicá el motivo de la suspensión o baja: se le muestra a la distribuidora');
    await enTransaccion(this.pool, async (c) => {
      const { rows } = await c.query<{ estado: EstadoServicio }>('SELECT estado FROM distribuidoras WHERE id = $1 AND NOT es_plataforma FOR UPDATE', [id]);
      if (!rows[0]) throw noEncontrado('La distribuidora');
      if (rows[0].estado === estado) throw conflicto(`La distribuidora ya está ${estado === 'activa' ? 'activa' : estado === 'suspendida' ? 'suspendida' : 'dada de baja'}`, 'SIN_CAMBIOS');
      await c.query('UPDATE distribuidoras SET estado = $2, estado_motivo = $3, estado_cambiado_en = NOW() WHERE id = $1', [id, estado, estado === 'activa' ? null : motivo]);
      await registrarAuditoria(c, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: `plataforma.distribuidora_${estado === 'activa' ? 'reactivar' : estado === 'suspendida' ? 'suspender' : 'baja'}`, entidad: 'distribuidora', entidadId: id, datos: { estadoAnterior: rows[0].estado, estado, motivo: motivo ?? null }, ip });
    });
    this.control.invalidar(id);
    if (estado !== 'activa') this.tiempoReal.desconectarDistribuidora(id);
    return (await this.resumenes([id]))[0]!;
  }

  /** Genera una contraseña temporal nueva para el administrador de la distribuidora (olvidó la suya y no puede recuperarla). */
  async restablecerAdmin(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<{ email: string; passwordTemporal: string }> {
    const { rows } = await this.pool.query<{ id: number; email: string }>("SELECT id, email::text AS email FROM usuarios WHERE distribuidora_id = $1 AND rol = 'admin' AND activo ORDER BY id LIMIT 1", [id]);
    if (!rows[0]) throw noEncontrado('El administrador de la distribuidora');
    const passwordTemporal = generarPasswordTemporal();
    const hash = await hashearPassword(passwordTemporal);
    await enTransaccion(this.pool, async (c) => {
      await c.query('UPDATE usuarios SET password_hash = $2, debe_cambiar_password = TRUE WHERE id = $1', [rows[0]!.id, hash]);
      await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE usuario_id = $1 AND revocado_en IS NULL', [rows[0]!.id]);
      await registrarAuditoria(c, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.admin_restablecer', entidad: 'usuario', entidadId: rows[0]!.id, datos: { distribuidoraId: id }, ip });
    });
    return { email: rows[0].email, passwordTemporal };
  }

  // ---------------------------------------------------------------- cobros del servicio
  /**
   * Emite la cuota del mes de cada distribuidora activa con precio, desde el mes en que arrancó el servicio.
   * Es idempotente (una cuota por distribuidora y período): se puede correr todos los días sin duplicar nada.
   */
  async generarCobros(hoy: string, soloDistribuidoraId?: number): Promise<number> {
    const periodo = periodoDe(hoy);
    const { rows } = await this.pool.query<{ id: number; plan: string | null; precio_mensual: string; dia_vencimiento: number }>(
      `SELECT d.id, p.nombre AS plan, d.precio_mensual, d.dia_vencimiento
       FROM distribuidoras d LEFT JOIN planes p ON p.id = d.plan_id
       WHERE NOT d.es_plataforma AND d.estado = 'activa' AND d.precio_mensual IS NOT NULL AND d.precio_mensual > 0
         AND to_char(d.servicio_desde, 'YYYY-MM') <= $1 AND ($2::int IS NULL OR d.id = $2)`,
      [periodo, soloDistribuidoraId ?? null],
    );
    let emitidos = 0;
    for (const d of rows) {
      const { rows: nuevo } = await this.pool.query<{ id: number; fecha_vencimiento: Date }>(
        `INSERT INTO cobros_plataforma (distribuidora_id, periodo, concepto, importe, emitido_en, fecha_vencimiento)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (distribuidora_id, periodo) DO NOTHING RETURNING id, fecha_vencimiento`,
        [d.id, periodo, `Servicio SurtidoAPP${d.plan ? ` · plan ${d.plan}` : ''} · ${nombreDelMes(periodo)}`, d.precio_mensual, hoy, fechaDeVencimiento(periodo, d.dia_vencimiento)],
      );
      if (nuevo.length === 0) continue;
      emitidos += 1;
      await this.notificaciones.notificar({
        distribuidoraId: d.id,
        tipo: 'cobro_servicio',
        titulo: `Cuota de SurtidoAPP de ${nombreDelMes(periodo)}`,
        mensaje: `Importe: ${formatearImporte(d.precio_mensual)}. Vence el ${aFecha(nuevo[0]!.fecha_vencimiento)!.split('-').reverse().join('/')}.`,
        link: '/suscripcion',
        destino: { permiso: 'usuarios:gestionar' },
        email: true,
      });
    }
    return emitidos;
  }

  /** Emite a mano la cuota de un período (por ejemplo, un mes anterior al alta o una cuota anulada que se vuelve a emitir). */
  async generarCobroManual(actor: UsuarioAutenticado, distribuidoraId: number, periodo: string, ip: string | null): Promise<CobroServicio> {
    const { rows } = await this.pool.query<{ plan: string | null; precio_mensual: string | null; dia_vencimiento: number }>('SELECT p.nombre AS plan, d.precio_mensual, d.dia_vencimiento FROM distribuidoras d LEFT JOIN planes p ON p.id = d.plan_id WHERE d.id = $1 AND NOT d.es_plataforma', [distribuidoraId]);
    const d = rows[0];
    if (!d) throw noEncontrado('La distribuidora');
    if (d.precio_mensual == null) throw datosInvalidos('La distribuidora no tiene precio mensual: definilo en su suscripción');
    const { rows: nuevo } = await this.pool.query<{ id: number }>(
      `INSERT INTO cobros_plataforma (distribuidora_id, periodo, concepto, importe, fecha_vencimiento)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (distribuidora_id, periodo) DO NOTHING RETURNING id`,
      [distribuidoraId, periodo, `Servicio SurtidoAPP${d.plan ? ` · plan ${d.plan}` : ''} · ${nombreDelMes(periodo)}`, d.precio_mensual, fechaDeVencimiento(periodo, d.dia_vencimiento)],
    );
    if (nuevo.length === 0) throw conflicto('Ya existe una cuota de ese período para la distribuidora', 'COBRO_EXISTENTE');
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.cobro_emitir', entidad: 'cobro_plataforma', entidadId: nuevo[0]!.id, datos: { distribuidoraId, periodo }, ip });
    return this.obtenerCobro(nuevo[0]!.id);
  }

  async listarCobros(filtros: z.infer<typeof esquemaFiltroCobros>): Promise<Pagina<CobroServicio>> {
    return this.consultarCobros(filtros, filtros.pagina, filtros.limite);
  }

  private async consultarCobros(filtros: { estado?: string | undefined; distribuidoraId?: number | undefined; periodo?: string | undefined }, pagina: number, limite: number): Promise<Pagina<CobroServicio>> {
    const hoy = hoyArgentina(new Date());
    const condiciones = `($1::int IS NULL OR c.distribuidora_id = $1) AND ($2::text IS NULL OR c.periodo = $2)
      AND ($3::text IS NULL OR ($3 = 'vencido' AND c.estado = 'pendiente' AND c.fecha_vencimiento < $4::date) OR ($3 = 'pendiente' AND c.estado = 'pendiente' AND c.fecha_vencimiento >= $4::date) OR ($3 IN ('pagado', 'anulado') AND c.estado = $3))`;
    const params = [filtros.distribuidoraId ?? null, filtros.periodo ?? null, filtros.estado ?? null, hoy];
    const { rows: total } = await this.pool.query(`SELECT COUNT(*) AS n FROM cobros_plataforma c WHERE ${condiciones}`, params);
    const { rows } = await this.pool.query(
      `SELECT c.*, d.nombre AS distribuidora FROM cobros_plataforma c JOIN distribuidoras d ON d.id = c.distribuidora_id
       WHERE ${condiciones} ORDER BY c.periodo DESC, d.nombre LIMIT $5 OFFSET $6`,
      [...params, limite, (pagina - 1) * limite],
    );
    return armarPagina(rows.map((r) => mapearCobro(r, hoy)), Number(total[0]!.n), pagina, limite);
  }

  private async obtenerCobro(id: number): Promise<CobroServicio> {
    const hoy = hoyArgentina(new Date());
    const { rows } = await this.pool.query('SELECT c.*, d.nombre AS distribuidora FROM cobros_plataforma c JOIN distribuidoras d ON d.id = c.distribuidora_id WHERE c.id = $1', [id]);
    if (!rows[0]) throw noEncontrado('La cuota');
    return mapearCobro(rows[0], hoy);
  }

  async registrarPago(actor: UsuarioAutenticado, id: number, datos: { medio: string; referencia?: string | null | undefined }, ip: string | null): Promise<CobroServicio> {
    const distribuidoraId = await enTransaccion(this.pool, async (c) => {
      const cobro = await bloquearCobro(c, id);
      if (cobro.estado !== 'pendiente') throw conflicto(cobro.estado === 'pagado' ? 'La cuota ya está paga' : 'La cuota está anulada', 'COBRO_NO_PENDIENTE');
      await c.query("UPDATE cobros_plataforma SET estado = 'pagado', pagado_en = NOW(), medio_pago = $2, referencia = $3, registrado_por = $4 WHERE id = $1", [id, datos.medio, datos.referencia ?? null, actor.id]);
      await registrarAuditoria(c, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.cobro_pagar', entidad: 'cobro_plataforma', entidadId: id, datos: { distribuidoraId: cobro.distribuidora_id, medio: datos.medio, importe: cobro.importe }, ip });
      return cobro.distribuidora_id;
    });
    const cobro = await this.obtenerCobro(id);
    await this.notificaciones.notificar({ distribuidoraId, tipo: 'cobro_servicio', titulo: 'Recibimos tu pago de SurtidoAPP', mensaje: `${cobro.concepto}: ${formatearImporte(cobro.importe)}. ¡Gracias!`, link: '/suscripcion', destino: { permiso: 'usuarios:gestionar' }, email: true });
    return cobro;
  }

  async anularCobro(actor: UsuarioAutenticado, id: number, motivo: string, ip: string | null): Promise<CobroServicio> {
    await enTransaccion(this.pool, async (c) => {
      const cobro = await bloquearCobro(c, id);
      if (cobro.estado !== 'pendiente') throw conflicto(cobro.estado === 'pagado' ? 'Una cuota paga no se puede anular' : 'La cuota ya está anulada', 'COBRO_NO_PENDIENTE');
      await c.query("UPDATE cobros_plataforma SET estado = 'anulado', anulado_motivo = $2 WHERE id = $1", [id, motivo]);
      await registrarAuditoria(c, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'plataforma.cobro_anular', entidad: 'cobro_plataforma', entidadId: id, datos: { distribuidoraId: cobro.distribuidora_id, motivo }, ip });
    });
    return this.obtenerCobro(id);
  }

  /** Avisa al dueño de las distribuidoras que quedaron en mora (una vez por semana por distribuidora) y a ellas mismas de la cuota vencida. */
  async avisarMora(hoy: string): Promise<number> {
    const { rows } = await this.pool.query<{ distribuidora_id: number; nombre: string; cuotas: string; importe: string; atraso: number }>(
      `SELECT c.distribuidora_id, d.nombre, COUNT(*) AS cuotas, SUM(c.importe) AS importe, MAX($1::date - c.fecha_vencimiento) AS atraso
       FROM cobros_plataforma c JOIN distribuidoras d ON d.id = c.distribuidora_id
       WHERE c.estado = 'pendiente' AND c.fecha_vencimiento < $1::date AND d.estado = 'activa'
         AND NOT EXISTS (SELECT 1 FROM notificaciones n JOIN usuarios u ON u.id = n.usuario_id WHERE u.distribuidora_id = c.distribuidora_id AND u.rol = 'admin' AND n.tipo = 'cobro_servicio_vencido' AND n.creado_en > NOW() - INTERVAL '7 days')
       GROUP BY c.distribuidora_id, d.nombre`,
      [hoy],
    );
    const { rows: plataforma } = await this.pool.query<{ id: number }>('SELECT id FROM distribuidoras WHERE es_plataforma');
    for (const m of rows) {
      await this.notificaciones.notificar({ distribuidoraId: m.distribuidora_id, tipo: 'cobro_servicio_vencido', titulo: 'Tenés una cuota de SurtidoAPP vencida', mensaje: `Deuda del servicio: ${formatearImporte(m.importe)}. Regularizala para evitar la suspensión.`, link: '/suscripcion', destino: { permiso: 'usuarios:gestionar' }, email: true });
    }
    if (rows.length > 0 && plataforma[0]) {
      await this.notificaciones.notificar({ distribuidoraId: plataforma[0].id, tipo: 'cobro_servicio_vencido', titulo: rows.length === 1 ? '1 distribuidora en mora' : `${rows.length} distribuidoras en mora`, mensaje: rows.map((m) => `${m.nombre} (${formatearImporte(m.importe)}, ${m.atraso} días)`).join(' · '), link: '/distribuidoras', destino: { permiso: 'plataforma:gestionar' } });
    }
    return rows.length;
  }

  // ---------------------------------------------------------------- resumen del dueño
  async resumen(): Promise<{
    distribuidoras: { activas: number; suspendidas: number; baja: number };
    ingresoMensualRecurrente: string;
    mes: { periodo: string; emitido: string; cobrado: string; pendiente: string };
    vencido: { importe: string; distribuidoras: number };
    enMora: { id: number; nombre: string; importe: string; diasDeAtraso: number }[];
  }> {
    const hoy = hoyArgentina(new Date());
    const periodo = periodoDe(hoy);
    const [{ rows: estados }, { rows: mes }, { rows: mora }] = await Promise.all([
      this.pool.query("SELECT COUNT(*) FILTER (WHERE estado = 'activa') AS activas, COUNT(*) FILTER (WHERE estado = 'suspendida') AS suspendidas, COUNT(*) FILTER (WHERE estado = 'baja') AS baja, COALESCE(SUM(precio_mensual) FILTER (WHERE estado = 'activa'), 0) AS mrr FROM distribuidoras WHERE NOT es_plataforma"),
      this.pool.query("SELECT COALESCE(SUM(importe) FILTER (WHERE estado <> 'anulado'), 0) AS emitido, COALESCE(SUM(importe) FILTER (WHERE estado = 'pagado'), 0) AS cobrado, COALESCE(SUM(importe) FILTER (WHERE estado = 'pendiente'), 0) AS pendiente FROM cobros_plataforma WHERE periodo = $1", [periodo]),
      this.pool.query(
        `SELECT c.distribuidora_id AS id, d.nombre, SUM(c.importe) AS importe, MAX($1::date - c.fecha_vencimiento) AS atraso
         FROM cobros_plataforma c JOIN distribuidoras d ON d.id = c.distribuidora_id
         WHERE c.estado = 'pendiente' AND c.fecha_vencimiento < $1::date GROUP BY c.distribuidora_id, d.nombre ORDER BY atraso DESC, d.nombre`,
        [hoy],
      ),
    ]);
    const e = estados[0]!;
    const total = mora.reduce((suma, m) => suma + Math.round(Number(m.importe) * 100), 0);
    return {
      distribuidoras: { activas: Number(e.activas), suspendidas: Number(e.suspendidas), baja: Number(e.baja) },
      ingresoMensualRecurrente: String(e.mrr),
      mes: { periodo, emitido: String(mes[0]!.emitido), cobrado: String(mes[0]!.cobrado), pendiente: String(mes[0]!.pendiente) },
      vencido: { importe: (total / 100).toFixed(2), distribuidoras: mora.length },
      enMora: mora.map((m) => ({ id: m.id, nombre: m.nombre, importe: String(m.importe), diasDeAtraso: Number(m.atraso) })),
    };
  }

  // ---------------------------------------------------------------- lo que ve la propia distribuidora
  async suscripcionDe(distribuidoraId: number): Promise<{
    estado: EstadoServicio;
    plan: { id: number; nombre: string } | null;
    precioMensual: string | null;
    diaVencimiento: number;
    servicioDesde: string;
    cobros: CobroServicio[];
    pendiente: string;
    vencido: { importe: string; cuotas: number; diasDeAtraso: number };
    proximoVencimiento: string | null;
    delegacionVerificadaEn: string | null;
  }> {
    const [d] = await this.resumenes([distribuidoraId]);
    if (!d) throw noEncontrado('La distribuidora');
    const cobros = await this.consultarCobros({ distribuidoraId }, 1, 24);
    const { rows } = await this.pool.query('SELECT arca_delegacion_verificada_en FROM distribuidoras WHERE id = $1', [distribuidoraId]);
    const pendientes = cobros.datos.filter((c) => c.estado === 'pendiente' || c.estado === 'vencido');
    const vencidos = cobros.datos.filter((c) => c.estado === 'vencido');
    const centavos = (lista: CobroServicio[]): number => lista.reduce((s, c) => s + Math.round(Number(c.importe) * 100), 0);
    return {
      estado: d.estado,
      plan: d.plan,
      precioMensual: d.precioMensual,
      diaVencimiento: d.diaVencimiento,
      servicioDesde: d.servicioDesde,
      cobros: cobros.datos,
      pendiente: (centavos(pendientes) / 100).toFixed(2),
      vencido: { importe: (centavos(vencidos) / 100).toFixed(2), cuotas: vencidos.length, diasDeAtraso: Math.max(0, ...vencidos.map((c) => c.diasDeAtraso)) },
      proximoVencimiento: pendientes.filter((c) => c.estado === 'pendiente').map((c) => c.fechaVencimiento).sort()[0] ?? null,
      delegacionVerificadaEn: aIso(rows[0]?.arca_delegacion_verificada_en),
    };
  }
}

const cumplimientoVacio = (): Cumplimiento => ({ cuotas: 0, pagadasATermino: 0, pagadasConDemora: 0, impagas: 0, porcentaje: null, demoraPromedioDias: 0, importeVencido: '0', diasDeAtrasoMaximo: 0 });

async function bloquearCobro(c: Cliente, id: number): Promise<{ estado: string; distribuidora_id: number; importe: string }> {
  const { rows } = await c.query<{ estado: string; distribuidora_id: number; importe: string }>('SELECT estado, distribuidora_id, importe FROM cobros_plataforma WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0]) throw noEncontrado('La cuota');
  return rows[0];
}

function mapearCobro(r: Record<string, unknown>, hoy: string): CobroServicio {
  const vence = aFecha(r.fecha_vencimiento)!;
  const vencido = r.estado === 'pendiente' && vence < hoy;
  const dias = vencido ? Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${vence}T12:00:00Z`)) / 86_400_000) : 0;
  return {
    id: r.id as number,
    distribuidoraId: r.distribuidora_id as number,
    distribuidora: r.distribuidora as string,
    periodo: r.periodo as string,
    concepto: r.concepto as string,
    importe: String(r.importe),
    emitidoEn: aFecha(r.emitido_en)!,
    fechaVencimiento: vence,
    estado: vencido ? 'vencido' : (r.estado as CobroServicio['estado']),
    diasDeAtraso: dias,
    pagadoEn: aIso(r.pagado_en),
    medioPago: (r.medio_pago as string | null) ?? null,
    referencia: (r.referencia as string | null) ?? null,
    anuladoMotivo: (r.anulado_motivo as string | null) ?? null,
  };
}
