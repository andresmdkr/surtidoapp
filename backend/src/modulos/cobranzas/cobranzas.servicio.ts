import { diferenciaDias, hoyArgentina, sumarDias } from '../../dominio/fechas.js';
import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import type { Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { conflicto, noEncontrado, prohibido } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { formatearImporte } from '../../utilidades/formato.js';
import { armarPagina, escaparLike, inicioDelDia, inicioDelDiaSiguiente, type Pagina } from '../../utilidades/esquemas.js';
import { ETIQUETA_MEDIO, type DatosRegistrarPago, type FiltrosDeudores, type FiltrosPagos, type MedioPago } from './cobranzas.esquemas.js';
import { bloquearComercio, reimputarPagos } from './imputacion.js';

export interface Deuda {
  movimientoId: number;
  pedidoId: number | null;
  pedidoNumero: number | null;
  concepto: string | null;
  fechaVencimiento: string | null;
  importe: string;
  pendiente: string;
  vencida: boolean;
  diasAtraso: number;
}

export interface CuentaComercio {
  comercio: { id: number; nombre: string };
  /** Lo que el comercio debe (negativo = saldo a favor). */
  saldo: string;
  vencido: string;
  /** null = sin tope; "0.00" = solo contado. */
  limiteCredito: string | null;
  creditoDisponible: string | null;
  deudas: Deuda[];
}

export interface Movimiento {
  id: number;
  fecha: Date;
  tipo: 'debito' | 'credito';
  origen: string;
  importe: string;
  concepto: string | null;
  fechaVencimiento: string | null;
  pedidoId: number | null;
  pedidoNumero: number | null;
  medio: MedioPago | null;
  saldoResultante: string;
}

export interface Pago {
  id: number;
  fecha: Date;
  comercio: { id: number; nombre: string };
  monto: string;
  medio: MedioPago;
  referencia: string | null;
  registradoPor: string | null;
  anulado: boolean;
  anuladoEn: Date | null;
  motivoAnulacion: string | null;
  /** Cuánto del pago ya se imputó a deudas (el resto queda como saldo a favor). */
  aplicado: string;
}

export interface Deudor {
  id: number;
  nombre: string;
  zona: string | null;
  saldo: string;
  vencido: string;
  limiteCredito: string | null;
  ultimoPago: Date | null;
  vencidaDesde: string | null;
  diasAtraso: number;
}

export interface ResumenCobranzas {
  cobradoMes: string;
  cobradoMesAnterior: string;
  /** Lo cobrado el mes anterior HASTA el mismo día del mes (para comparar períodos iguales: un mes a medias contra uno completo daría una baja falsa). */
  cobradoMesAnteriorAlDia: string;
  /** Día del mes hasta el que se compara (hoy). */
  diaDelMes: number;
  /** Deuda que todavía no venció. */
  aCobrar: string;
  vencido: string;
  comerciosConDeuda: number;
  comerciosVencidos: number;
  /** Plata que los comercios pagaron de más (saldo a favor) y cuántos comercios la tienen. */
  aFavor: string;
  comerciosAFavor: number;
}

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;
const restoDe = (error: unknown): string => (error as { constraint?: string }).constraint ?? '';

/** Primer día del mes de una fecha 'aaaa-mm-dd' y el del mes siguiente. */
function limitesDelMes(hoy: string, desplazamiento = 0): { desde: string; hasta: string } {
  const [anio, mes] = hoy.split('-').map(Number) as [number, number];
  const marcar = (a: number, m: number): string => `${a + Math.floor((m - 1) / 12)}-${String(((((m - 1) % 12) + 12) % 12) + 1).padStart(2, '0')}-01`;
  return { desde: marcar(anio, mes + desplazamiento), hasta: marcar(anio, mes + desplazamiento + 1) };
}

export class ServicioCobranzas {
  constructor(
    private readonly pool: Pool,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  /**
   * Registra un cobro: crea el pago, el crédito en la cuenta corriente y lo imputa a las deudas más antiguas.
   * Si lo cobrado supera la deuda, el resto queda como saldo a favor. Reintentar con la misma clave devuelve el
   * mismo pago (no se cobra dos veces).
   */
  async registrarPago(actor: UsuarioAutenticado, datos: DatosRegistrarPago, ip: string | null): Promise<{ pago: Pago; cuenta: CuentaComercio; creado: boolean }> {
    if (datos.claveIdempotencia) {
      const existente = await this.buscarPorClave(actor.distribuidoraId, datos.comercioId, datos.claveIdempotencia);
      if (existente) return { pago: await this.obtenerPago(actor, existente), cuenta: await this.cuenta(actor, datos.comercioId), creado: false };
    }

    let pagoId: number;
    try {
      pagoId = await enTransaccion(this.pool, async (c) => {
        await bloquearComercio(c, actor.distribuidoraId, datos.comercioId);
        const { rows } = await c.query<{ id: number }>(
          `INSERT INTO pagos (distribuidora_id, comercio_id, monto, medio, referencia, usuario_id, clave_idempotencia)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [actor.distribuidoraId, datos.comercioId, datos.monto, datos.medio, datos.referencia ?? null, actor.id, datos.claveIdempotencia ?? null],
        );
        const id = rows[0]!.id;
        await c.query(
          `INSERT INTO movimientos_cuenta (distribuidora_id, comercio_id, tipo, origen, importe, pago_id, concepto, usuario_id)
           VALUES ($1, $2, 'credito', 'pago', $3, $4, $5, $6)`,
          [actor.distribuidoraId, datos.comercioId, datos.monto, id, `Pago (${datos.medio.replace('_', ' ')})`, actor.id],
        );
        await reimputarPagos(c, datos.comercioId);
        return id;
      });
    } catch (error) {
      // Dos envíos simultáneos con la misma clave: el segundo choca con el índice único y recibe el mismo pago.
      if (codigoPg(error) === '23505' && restoDe(error).includes('clave_idempotencia') && datos.claveIdempotencia) {
        const existente = await this.buscarPorClave(actor.distribuidoraId, datos.comercioId, datos.claveIdempotencia);
        if (existente) return { pago: await this.obtenerPago(actor, existente), cuenta: await this.cuenta(actor, datos.comercioId), creado: false };
      }
      throw error;
    }

    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'pago.registrar',
      entidad: 'pago',
      entidadId: pagoId,
      datos: { comercioId: datos.comercioId, monto: datos.monto, medio: datos.medio, referencia: datos.referencia ?? null },
      ip,
    });
    const pago = await this.obtenerPago(actor, pagoId);
    const importe = formatearImporte(pago.monto);
    // El comercio ve que se acreditó su pago; el resto del personal de cobranzas, que alguien cobró.
    await this.notificaciones.notificar({ distribuidoraId: actor.distribuidoraId, tipo: 'pago_registrado', titulo: `Registramos tu pago de ${importe}`, mensaje: `Medio: ${ETIQUETA_MEDIO[pago.medio]}.`, link: '/cuenta', destino: { comercioId: datos.comercioId } });
    await this.notificaciones.notificar({ distribuidoraId: actor.distribuidoraId, tipo: 'pago_registrado', titulo: `Pago de ${importe} de ${pago.comercio.nombre}`, mensaje: `Lo registró ${pago.registradoPor ?? 'el sistema'}.`, link: `/cobranzas/${datos.comercioId}`, destino: { permiso: 'cuenta:ver_todas' }, excluirUsuarioId: actor.id });
    return { pago, cuenta: await this.cuenta(actor, datos.comercioId), creado: true };
  }

  /**
   * Anula un pago cargado por error. No se borra: queda marcado, con motivo y quién lo anuló, y la cuenta
   * corriente suma un movimiento de signo contrario. Las deudas que cubría vuelven a quedar pendientes (salvo
   * que otro pago con saldo libre las cubra).
   */
  async anularPago(actor: UsuarioAutenticado, id: number, motivo: string, ip: string | null): Promise<Pago> {
    await enTransaccion(this.pool, async (c) => {
      const { rows: previo } = await c.query<{ comercio_id: number }>('SELECT comercio_id FROM pagos WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
      if (!previo[0]) throw noEncontrado('El pago');
      await bloquearComercio(c, actor.distribuidoraId, previo[0].comercio_id);
      const { rows } = await c.query<{ anulado: boolean; monto: string }>('SELECT anulado, monto FROM pagos WHERE id = $1 FOR UPDATE', [id]);
      if (rows[0]!.anulado) throw conflicto('El pago ya estaba anulado.', 'PAGO_YA_ANULADO');
      await c.query('UPDATE pagos SET anulado = TRUE, anulado_en = NOW(), anulado_por = $2, motivo_anulacion = $3 WHERE id = $1', [id, actor.id, motivo]);
      await c.query(
        `INSERT INTO movimientos_cuenta (distribuidora_id, comercio_id, tipo, origen, importe, pago_id, concepto, usuario_id)
         VALUES ($1, $2, 'debito', 'anulacion_pago', $3, $4, $5, $6)`,
        [actor.distribuidoraId, previo[0].comercio_id, rows[0]!.monto, id, `Anulación de pago #${id}: ${motivo}`, actor.id],
      );
      await reimputarPagos(c, previo[0].comercio_id);
    });
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'pago.anular', entidad: 'pago', entidadId: id, datos: { motivo }, ip });
    const pago = await this.obtenerPago(actor, id);
    await this.notificaciones.notificar({ distribuidoraId: actor.distribuidoraId, tipo: 'pago_anulado', titulo: `Anulamos un pago de ${formatearImporte(pago.monto)}`, mensaje: motivo, link: '/cuenta', destino: { comercioId: pago.comercio.id }, excluirUsuarioId: actor.id });
    return pago;
  }

  /** Comercio sobre el que se consulta: el propio si es un comercio; si no, el indicado (de esta distribuidora). */
  private comercioConsultado(actor: UsuarioAutenticado, comercioId?: number): number {
    if (actor.rol === 'comercio') {
      if (!actor.comercioId) throw prohibido();
      return actor.comercioId;
    }
    if (!comercioId) throw noEncontrado('El comercio');
    return comercioId;
  }

  /** Saldo, deuda vencida, crédito y deudas pendientes de un comercio. */
  async cuenta(actor: UsuarioAutenticado, comercioSolicitado?: number): Promise<CuentaComercio> {
    const comercioId = this.comercioConsultado(actor, comercioSolicitado);
    const { rows } = await this.pool.query(
      `SELECT c.id, c.nombre, c.limite_credito, COALESCE(s.saldo, 0) AS saldo, COALESCE(s.vencido, 0) AS vencido
       FROM comercios c LEFT JOIN saldos_comercio s ON s.comercio_id = c.id WHERE c.id = $1 AND c.distribuidora_id = $2`,
      [comercioId, actor.distribuidoraId],
    );
    const f = rows[0];
    if (!f) throw noEncontrado('El comercio');

    const { rows: filas } = await this.pool.query(
      `SELECT d.movimiento_id, d.importe, d.pendiente, d.fecha_vencimiento::text AS vence, m.concepto, m.pedido_id, p.numero AS pedido_numero
       FROM deudas_pendientes d JOIN movimientos_cuenta m ON m.id = d.movimiento_id LEFT JOIN pedidos p ON p.id = m.pedido_id
       WHERE d.comercio_id = $1 AND d.pendiente > 0 ORDER BY d.fecha_vencimiento NULLS LAST, d.movimiento_id`,
      [comercioId],
    );
    const hoy = hoyArgentina(new Date());
    const deudas: Deuda[] = filas.map((d) => {
      const atraso = d.vence ? Math.max(0, diferenciaDias(d.vence, hoy)) : 0;
      return {
        movimientoId: d.movimiento_id,
        pedidoId: d.pedido_id,
        pedidoNumero: d.pedido_numero,
        concepto: d.concepto,
        fechaVencimiento: d.vence,
        importe: dinero(d.importe),
        pendiente: dinero(d.pendiente),
        vencida: atraso > 0,
        diasAtraso: atraso,
      };
    });

    const limite = f.limite_credito === null ? null : pesosACentavos(f.limite_credito);
    return {
      comercio: { id: f.id, nombre: f.nombre },
      saldo: dinero(f.saldo),
      vencido: dinero(f.vencido),
      limiteCredito: limite === null ? null : centavosAPesos(limite),
      creditoDisponible: limite === null ? null : centavosAPesos(Math.max(0, limite - pesosACentavos(f.saldo))),
      deudas,
    };
  }

  /** Libro de la cuenta corriente, del más nuevo al más viejo, con el saldo después de cada movimiento. */
  async movimientos(actor: UsuarioAutenticado, comercioSolicitado: number | undefined, pagina: number, limite: number): Promise<Pagina<Movimiento>> {
    const comercioId = this.comercioConsultado(actor, comercioSolicitado);
    const { rows: existe } = await this.pool.query('SELECT 1 FROM comercios WHERE id = $1 AND distribuidora_id = $2', [comercioId, actor.distribuidoraId]);
    if (existe.length === 0) throw noEncontrado('El comercio');
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT m.id, m.creado_en, m.tipo, m.origen, m.importe, m.concepto, m.fecha_vencimiento::text AS vence,
                m.pedido_id, p.numero AS pedido_numero, pg.medio,
                SUM(CASE WHEN m.tipo = 'debito' THEN m.importe ELSE -m.importe END) OVER (ORDER BY m.creado_en, m.id) AS saldo_resultante,
                COUNT(*) OVER () AS total
         FROM movimientos_cuenta m LEFT JOIN pedidos p ON p.id = m.pedido_id LEFT JOIN pagos pg ON pg.id = m.pago_id
         WHERE m.comercio_id = $1 AND m.distribuidora_id = $2
       ) t ORDER BY creado_en DESC, id DESC LIMIT $3 OFFSET $4`,
      [comercioId, actor.distribuidoraId, limite, (pagina - 1) * limite],
    );
    const datos: Movimiento[] = rows.map((r) => ({
      id: r.id,
      fecha: r.creado_en,
      tipo: r.tipo,
      origen: r.origen,
      importe: r.importe,
      concepto: r.concepto,
      fechaVencimiento: r.vence,
      pedidoId: r.pedido_id,
      pedidoNumero: r.pedido_numero,
      medio: r.medio,
      saldoResultante: dinero(r.saldo_resultante),
    }));
    return armarPagina(datos, rows[0] ? Number(rows[0].total) : 0, pagina, limite);
  }

  /** Los cobros que registró la propia persona (el repartidor ve los suyos, de hoy y de antes) y cuánto cobró hoy sin contar los anulados. */
  async misPagos(actor: UsuarioAutenticado, f: FiltrosPagos): Promise<Pagina<Pago> & { cobradoHoy: string; cantidadHoy: number }> {
    const pagina = await this.listarPagos(actor, f, actor.id);
    const { rows } = await this.pool.query(
      `SELECT COALESCE(SUM(monto), 0) AS total, COUNT(*) AS cantidad FROM pagos
       WHERE distribuidora_id = $1 AND usuario_id = $2 AND NOT anulado
         AND (creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`,
      [actor.distribuidoraId, actor.id],
    );
    return { ...pagina, cobradoHoy: dinero(rows[0].total), cantidadHoy: Number(rows[0].cantidad) };
  }

  async listarPagos(actor: UsuarioAutenticado, f: FiltrosPagos, soloDelUsuario?: number): Promise<Pagina<Pago>> {
    const condiciones = ['p.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    const comercioId = actor.rol === 'comercio' ? this.comercioConsultado(actor) : f.comercioId;
    if (comercioId) agregar((m) => `p.comercio_id = ${m}`, comercioId);
    if (soloDelUsuario !== undefined) agregar((m) => `p.usuario_id = ${m}`, soloDelUsuario);
    if (f.medio) agregar((m) => `p.medio = ${m}`, f.medio);
    if (f.anulados !== undefined) agregar((m) => `p.anulado = ${m}`, f.anulados);
    if (f.desde) agregar((m) => `p.creado_en >= ${m}::timestamptz`, inicioDelDia(f.desde));
    if (f.hasta) agregar((m) => `p.creado_en < ${m}::timestamptz`, inicioDelDiaSiguiente(f.hasta));
    valores.push(f.limite, (f.pagina - 1) * f.limite);

    const { rows } = await this.pool.query(
      `${SELECT_PAGO.columnas}, COUNT(*) OVER() AS total_filas ${SELECT_PAGO.desde}
       WHERE ${condiciones.join(' AND ')}
       ORDER BY p.creado_en DESC, p.id DESC LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return armarPagina(rows.map(aPago), rows[0] ? Number(rows[0].total_filas) : 0, f.pagina, f.limite);
  }

  async obtenerPago(actor: UsuarioAutenticado, id: number): Promise<Pago> {
    const { rows } = await this.pool.query(`${SELECT_PAGO.columnas} ${SELECT_PAGO.desde} WHERE p.id = $1 AND p.distribuidora_id = $2`, [id, actor.distribuidoraId]);
    if (!rows[0]) throw noEncontrado('El pago');
    return aPago(rows[0]);
  }

  /** Comercios con deuda, los vencidos primero. */
  async deudores(actor: UsuarioAutenticado, f: FiltrosDeudores): Promise<Pagina<Deudor>> {
    const estado = f.estado ?? (f.vencidos ? 'vencidos' : 'deuda');
    const condiciones = ['s.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    if (estado === 'deuda') condiciones.push('s.saldo > 0');
    else if (estado === 'vencidos') condiciones.push('s.saldo > 0', 's.vencido > 0');
    else if (estado === 'a_favor') condiciones.push('s.saldo < 0');
    else if (estado === 'al_dia') condiciones.push('s.saldo = 0', 'c.activo');
    else condiciones.push('c.activo');
    if (f.buscar) {
      valores.push(`%${escaparLike(f.buscar)}%`);
      condiciones.push(`c.nombre ILIKE $${valores.length}`);
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);
    const { rows } = await this.pool.query(
      `SELECT c.id, c.nombre, z.nombre AS zona, s.saldo, s.vencido, c.limite_credito,
              (SELECT MAX(p.creado_en) FROM pagos p WHERE p.comercio_id = c.id AND NOT p.anulado) AS ultimo_pago,
              (SELECT MIN(d.fecha_vencimiento)::text FROM deudas_pendientes d
                WHERE d.comercio_id = c.id AND d.pendiente > 0 AND d.fecha_vencimiento < CURRENT_DATE) AS vencida_desde,
              COUNT(*) OVER() AS total
       FROM saldos_comercio s JOIN comercios c ON c.id = s.comercio_id LEFT JOIN zonas z ON z.id = c.zona_id
       WHERE ${condiciones.join(' AND ')}
       ORDER BY ${estado === 'a_favor' ? 's.saldo ASC' : 's.vencido DESC, s.saldo DESC'}, c.nombre LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    const hoy = hoyArgentina(new Date());
    const datos: Deudor[] = rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      zona: r.zona,
      saldo: dinero(r.saldo),
      vencido: dinero(r.vencido),
      limiteCredito: r.limite_credito === null ? null : dinero(r.limite_credito),
      ultimoPago: r.ultimo_pago,
      vencidaDesde: r.vencida_desde,
      diasAtraso: r.vencida_desde ? Math.max(0, diferenciaDias(r.vencida_desde, hoy)) : 0,
    }));
    return armarPagina(datos, rows[0] ? Number(rows[0].total) : 0, f.pagina, f.limite);
  }

  /** Cobrado este mes y el anterior, y cuánto hay por cobrar (en plazo) y vencido. */
  async resumen(actor: UsuarioAutenticado): Promise<ResumenCobranzas> {
    const hoy = hoyArgentina(new Date());
    const actual = limitesDelMes(hoy);
    const anterior = limitesDelMes(hoy, -1);
    const diaDelMes = Number(hoy.slice(8, 10));
    const anteriorHasta = sumarDias(anterior.desde, Math.min(diaDelMes, diferenciaDias(anterior.desde, actual.desde)));
    const { rows: cobrado } = await this.pool.query(
      `SELECT COALESCE(SUM(monto) FILTER (WHERE creado_en >= $2::timestamptz AND creado_en < $3::timestamptz), 0) AS mes,
              COALESCE(SUM(monto) FILTER (WHERE creado_en >= $4::timestamptz AND creado_en < $2::timestamptz), 0) AS anterior,
              COALESCE(SUM(monto) FILTER (WHERE creado_en >= $4::timestamptz AND creado_en < $5::timestamptz), 0) AS anterior_al_dia
       FROM pagos WHERE distribuidora_id = $1 AND NOT anulado`,
      [actor.distribuidoraId, inicioDelDia(actual.desde), inicioDelDia(actual.hasta), inicioDelDia(anterior.desde), inicioDelDia(anteriorHasta)],
    );
    const { rows: deuda } = await this.pool.query(
      `SELECT COALESCE(SUM(GREATEST(saldo, 0)), 0) AS total, COALESCE(SUM(vencido), 0) AS vencido,
              COUNT(*) FILTER (WHERE saldo > 0) AS con_deuda, COUNT(*) FILTER (WHERE vencido > 0) AS vencidos,
              COALESCE(SUM(-saldo) FILTER (WHERE saldo < 0), 0) AS a_favor, COUNT(*) FILTER (WHERE saldo < 0) AS con_saldo_a_favor
       FROM saldos_comercio WHERE distribuidora_id = $1`,
      [actor.distribuidoraId],
    );
    const d = deuda[0];
    return {
      cobradoMes: dinero(cobrado[0].mes),
      cobradoMesAnterior: dinero(cobrado[0].anterior),
      cobradoMesAnteriorAlDia: dinero(cobrado[0].anterior_al_dia),
      diaDelMes,
      aCobrar: centavosAPesos(pesosACentavos(d.total) - pesosACentavos(d.vencido)),
      vencido: dinero(d.vencido),
      comerciosConDeuda: Number(d.con_deuda),
      comerciosVencidos: Number(d.vencidos),
      aFavor: dinero(d.a_favor),
      comerciosAFavor: Number(d.con_saldo_a_favor),
    };
  }

  private async buscarPorClave(distribuidoraId: number, comercioId: number, clave: string): Promise<number | null> {
    const { rows } = await this.pool.query<{ id: number }>(
      'SELECT id FROM pagos WHERE distribuidora_id = $1 AND comercio_id = $2 AND clave_idempotencia = $3',
      [distribuidoraId, comercioId, clave],
    );
    return rows[0]?.id ?? null;
  }
}

const SELECT_PAGO = {
  columnas: `SELECT p.id, p.creado_en, p.monto, p.medio, p.referencia, p.anulado, p.anulado_en, p.motivo_anulacion,
       c.id AS comercio_id, c.nombre AS comercio_nombre, u.nombre AS usuario_nombre,
       COALESCE((SELECT SUM(a.importe) FROM pago_aplicaciones a WHERE a.pago_id = p.id), 0) AS aplicado`,
  desde: `FROM pagos p JOIN comercios c ON c.id = p.comercio_id LEFT JOIN usuarios u ON u.id = p.usuario_id`,
};

/** Importe con exactamente 2 decimales (las sumas de la base pueden volver como "0"). */
const dinero = (valor: string | number): string => centavosAPesos(pesosACentavos(valor));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function aPago(r: any): Pago {
  return {
    id: r.id,
    fecha: r.creado_en,
    comercio: { id: r.comercio_id, nombre: r.comercio_nombre },
    monto: r.monto,
    medio: r.medio,
    referencia: r.referencia,
    registradoPor: r.usuario_nombre,
    anulado: r.anulado,
    anuladoEn: r.anulado_en,
    motivoAnulacion: r.motivo_anulacion,
    aplicado: dinero(r.aplicado),
  };
}
