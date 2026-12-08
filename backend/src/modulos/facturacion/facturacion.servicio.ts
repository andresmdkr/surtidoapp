import { CODIGO_COMPROBANTE, CODIGO_CONDICION_IVA, CODIGO_NOTA_CREDITO, aCentavos, aPesos, codigoAlicuota, desglosarIva, numeroDeComprobante, soloDigitos, tipoDeFactura, type CondicionIva, type TipoFactura } from '../../dominio/facturacion.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import type { Pool } from '../../db/pool.js';
import { conflicto, ErrorApp, noEncontrado, prohibido } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { armarPagina, escaparLike, inicioDelDia, inicioDelDiaSiguiente, type Pagina } from '../../utilidades/esquemas.js';
import { formatearImporte } from '../../utilidades/formato.js';
import { infoProveedorArca, type FabricaEmisor, type ProveedorArca } from './arca/fabrica.js';
import { ErrorArca, type EmisorArca, type EstadoArca } from './arca/tipos.js';
import type { DatosConfiguracionFacturacion, FiltrosFacturas, FiltrosPendientes } from './facturacion.esquemas.js';

export interface Factura {
  id: number;
  pedidoId: number;
  pedidoNumero: number;
  comercio: { id: number; nombre: string };
  tipo: TipoFactura;
  ambiente: 'simulado' | 'homologacion' | 'produccion';
  puntoVenta: number;
  numero: number | null;
  /** 0001-00000012 (null mientras no tenga número). */
  numeroCompleto: string | null;
  fechaEmision: string | null;
  cae: string | null;
  caeVencimiento: string | null;
  importeNeto: string;
  importeIva: string;
  importeTotal: string;
  estado: 'pendiente' | 'emitida' | 'error' | 'anulada';
  errorDetalle: string | null;
  creadoEn: Date;
  /** true si es la nota de crédito que anula otra factura. */
  esNotaCredito: boolean;
  /** Solo en una nota de crédito: la factura que anula. */
  facturaAsociada: { id: number; tipo: TipoFactura; numeroCompleto: string } | null;
  /** Solo en una factura anulada: la nota de crédito que la anuló, cuándo y por qué. */
  notaCredito: { id: number; numeroCompleto: string; fechaEmision: string | null } | null;
  anuladaEn: Date | null;
  motivoAnulacion: string | null;
}

export interface ConfiguracionFacturacion {
  razonSocial: string | null;
  nombre: string;
  cuit: string | null;
  condicionIva: CondicionIva | null;
  domicilio: string | null;
  inicioActividades: string | null;
  puntoVenta: number | null;
  ambienteArca: 'homologacion' | 'produccion';
}

export interface DelegacionArca {
  /** `simulado`: no hace falta delegar nada. `real`: la distribuidora tiene que delegar el servicio al proveedor. */
  modo: 'simulado' | 'real';
  proveedor: ProveedorArca | null;
  verificadaEn: string | null;
}

export interface ResultadoVerificacion {
  ok: boolean;
  modo: 'simulado' | 'real';
  mensaje: string;
  puntosDeVenta: number[];
}

export interface EstadoFacturacion {
  delegacion: DelegacionArca;
  configuracion: ConfiguracionFacturacion;
  /** Qué datos faltan para poder facturar. */
  faltantes: string[];
  arca: (EstadoArca & { error: string | null }) | null;
}

export interface PedidoPendiente {
  pedidoId: number;
  numero: number;
  comercio: { id: number; nombre: string; condicionIva: CondicionIva | null };
  /** Tipo de factura que se va a emitir (lo definen la condición frente al IVA de la distribuidora y la del comercio). */
  tipoPrevisto: TipoFactura | null;
  total: string;
  entregadoEn: Date | null;
  /** Si ya se intentó y falló, el motivo. */
  errorDetalle: string | null;
}

/** Todo lo necesario para dibujar el PDF de una factura. */
export interface DatosPdf {
  factura: Factura;
  emisor: { razonSocial: string; cuit: string; condicionIva: CondicionIva; domicilio: string; inicioActividades: string | null };
  receptor: { razonSocial: string; cuit: string | null; condicionIva: string; domicilio: string | null };
  lineas: { codigo: string | null; nombre: string; cantidad: number; precioUnitario: string; precioUnitarioNeto: string; alicuotaIva: number; subtotalNeto: string; subtotalIva: string; subtotal: string }[];
  iva: { alicuota: number; base: string; importe: string }[];
  vencimientoPago: string | null;
}

const ETIQUETA_FALTANTE: Record<string, string> = { cuit: 'CUIT', razon_social: 'razón social', condicion_iva: 'condición frente al IVA', domicilio: 'domicilio', punto_venta: 'punto de venta' };

const COLUMNAS_FACTURA = `f.id, f.pedido_id, p.numero AS pedido_numero, c.id AS comercio_id, c.nombre AS comercio_nombre, f.tipo, f.ambiente, f.punto_venta, f.numero,
  f.fecha_emision::text AS fecha_emision, f.cae, f.cae_vencimiento::text AS cae_vencimiento, f.importe_neto, f.importe_iva, f.importe_total, f.estado, f.error_detalle, f.creado_en,
  f.es_nota_credito, f.anulada_en, f.motivo_anulacion,
  aso.id AS aso_id, aso.tipo AS aso_tipo, aso.punto_venta AS aso_pv, aso.numero AS aso_numero,
  nc.id AS nc_id, nc.punto_venta AS nc_pv, nc.numero AS nc_numero, nc.fecha_emision::text AS nc_fecha`;
const DESDE_FACTURA = `facturas f JOIN pedidos p ON p.id = f.pedido_id JOIN comercios c ON c.id = p.comercio_id
  LEFT JOIN facturas aso ON aso.id = f.factura_asociada_id
  LEFT JOIN facturas nc ON nc.factura_asociada_id = f.id AND nc.estado = 'emitida'`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const aFactura = (r: any): Factura => ({
  id: r.id,
  pedidoId: r.pedido_id,
  pedidoNumero: r.pedido_numero,
  comercio: { id: r.comercio_id, nombre: r.comercio_nombre },
  tipo: r.tipo,
  ambiente: r.ambiente,
  puntoVenta: r.punto_venta,
  numero: r.numero,
  numeroCompleto: r.numero ? numeroDeComprobante(r.punto_venta, r.numero) : null,
  fechaEmision: r.fecha_emision,
  cae: r.cae,
  caeVencimiento: r.cae_vencimiento,
  importeNeto: r.importe_neto,
  importeIva: r.importe_iva,
  importeTotal: r.importe_total,
  estado: r.estado,
  errorDetalle: r.error_detalle,
  creadoEn: r.creado_en,
  esNotaCredito: r.es_nota_credito,
  facturaAsociada: r.aso_id ? { id: r.aso_id, tipo: r.aso_tipo, numeroCompleto: numeroDeComprobante(r.aso_pv, r.aso_numero) } : null,
  notaCredito: r.nc_id ? { id: r.nc_id, numeroCompleto: numeroDeComprobante(r.nc_pv, r.nc_numero), fechaEmision: r.nc_fecha } : null,
  anuladaEn: r.anulada_en,
  motivoAnulacion: r.motivo_anulacion,
});

export class ServicioFacturacion {
  constructor(
    private readonly pool: Pool,
    private readonly fabrica: FabricaEmisor,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  // ---------------------------------------------------------------- configuración y estado

  private async distribuidora(id: number) {
    const { rows } = await this.pool.query('SELECT id, nombre, razon_social, cuit, condicion_iva, domicilio, inicio_actividades::text AS inicio_actividades, punto_venta, ambiente_arca FROM distribuidoras WHERE id = $1', [id]);
    if (!rows[0]) throw noEncontrado('La distribuidora');
    return rows[0] as { id: number; nombre: string; razon_social: string | null; cuit: string | null; condicion_iva: CondicionIva | null; domicilio: string | null; inicio_actividades: string | null; punto_venta: number | null; ambiente_arca: 'homologacion' | 'produccion' };
  }

  private faltantes(d: Awaited<ReturnType<ServicioFacturacion['distribuidora']>>): string[] {
    const faltan = [d.cuit ? null : 'cuit', d.razon_social ? null : 'razon_social', d.condicion_iva ? null : 'condicion_iva', d.domicilio ? null : 'domicilio', d.punto_venta ? null : 'punto_venta'].filter(Boolean) as string[];
    return faltan.map((f) => ETIQUETA_FALTANTE[f]!);
  }

  private aConfiguracion(d: Awaited<ReturnType<ServicioFacturacion['distribuidora']>>): ConfiguracionFacturacion {
    return { razonSocial: d.razon_social, nombre: d.nombre, cuit: d.cuit, condicionIva: d.condicion_iva, domicilio: d.domicilio, inicioActividades: d.inicio_actividades, puntoVenta: d.punto_venta, ambienteArca: d.ambiente_arca };
  }

  async estado(actor: UsuarioAutenticado, consultarArca = true): Promise<EstadoFacturacion> {
    const d = await this.distribuidora(actor.distribuidoraId);
    let arca: EstadoFacturacion['arca'] = null;
    if (consultarArca) {
      try {
        arca = { ...(await this.fabrica({ id: d.id, cuit: d.cuit, ambienteArca: d.ambiente_arca }).estado()), error: null };
      } catch (error) {
        arca = { modo: 'real', ambiente: d.ambiente_arca, servidores: null, error: error instanceof Error ? error.message : 'No se pudo consultar a ARCA' };
      }
    }
    const { rows } = await this.pool.query('SELECT arca_delegacion_verificada_en FROM distribuidoras WHERE id = $1', [d.id]);
    const delegacion: DelegacionArca = { modo: arca?.modo ?? 'real', proveedor: infoProveedorArca(), verificadaEn: rows[0]?.arca_delegacion_verificada_en?.toISOString() ?? null };
    return { delegacion, configuracion: this.aConfiguracion(d), faltantes: this.faltantes(d), arca };
  }

  /**
   * Comprueba que la distribuidora ya delegó el servicio de factura electrónica a SurtidoAPP: pide a ARCA, con el
   * certificado del proveedor y el CUIT de la distribuidora, sus puntos de venta. Si no delegó, ARCA lo rechaza.
   */
  async verificarDelegacion(actor: UsuarioAutenticado, ip: string | null): Promise<ResultadoVerificacion> {
    const d = await this.distribuidora(actor.distribuidoraId);
    if (!d.cuit) throw conflicto('Cargá primero el CUIT de la distribuidora en los datos del emisor', 'ARCA_NO_CONFIGURADO');
    let emisor: EmisorArca;
    try {
      emisor = this.fabrica({ id: d.id, cuit: d.cuit, ambienteArca: d.ambiente_arca });
    } catch (error) {
      if (error instanceof ErrorArca) throw conflicto(error.message, 'ARCA_NO_CONFIGURADO');
      throw error;
    }
    if (emisor.modo === 'simulado') return { ok: true, modo: 'simulado', mensaje: 'El sistema está en modo de prueba: no hace falta delegar nada en ARCA.', puntosDeVenta: d.punto_venta ? [d.punto_venta] : [] };
    let puntos: number[];
    try {
      puntos = await emisor.puntosDeVenta();
    } catch (error) {
      if (!(error instanceof ErrorArca)) throw error;
      // Un rechazo de ARCA invalida la verificación anterior; una caída de la conexión no dice nada sobre la delegación.
      if (error.codigo !== 'SIN_CONEXION') await this.pool.query('UPDATE distribuidoras SET arca_delegacion_verificada_en = NULL WHERE id = $1', [d.id]);
      await registrarAuditoria(this.pool, { distribuidoraId: d.id, usuarioId: actor.id, accion: 'facturacion.verificar_delegacion', entidad: 'distribuidora', entidadId: d.id, datos: { ok: false, error: error.message }, ip });
      return { ok: false, modo: 'real', mensaje: `ARCA no aceptó la conexión: ${error.message} Revisá que hayas delegado el servicio «Facturación electrónica» a SurtidoAPP.`, puntosDeVenta: [] };
    }
    const ok = d.punto_venta != null && puntos.includes(d.punto_venta);
    await this.pool.query('UPDATE distribuidoras SET arca_delegacion_verificada_en = CASE WHEN $2 THEN NOW() ELSE NULL END WHERE id = $1', [d.id, ok]);
    await registrarAuditoria(this.pool, { distribuidoraId: d.id, usuarioId: actor.id, accion: 'facturacion.verificar_delegacion', entidad: 'distribuidora', entidadId: d.id, datos: { ok, puntosDeVenta: puntos }, ip });
    return {
      ok,
      modo: 'real',
      puntosDeVenta: puntos,
      mensaje: ok
        ? 'Conexión correcta: SurtidoAPP puede facturar por tu distribuidora.'
        : puntos.length === 0
          ? 'La conexión con ARCA funciona, pero ARCA no informa puntos de venta habilitados para factura electrónica por web service. Creá uno en ARCA («Administración de puntos de venta y domicilios», sistema «RECE para aplicativo y web services»). En el ambiente de pruebas ARCA puede aceptar comprobantes igual.'
          : `El punto de venta ${d.punto_venta ?? '(sin cargar)'} no está habilitado para web services. Los habilitados son: ${puntos.join(', ')}.`,
    };
  }

  async actualizarConfiguracion(actor: UsuarioAutenticado, datos: DatosConfiguracionFacturacion, ip: string | null): Promise<ConfiguracionFacturacion> {
    const columnas: Record<string, string> = { razonSocial: 'razon_social', cuit: 'cuit', condicionIva: 'condicion_iva', domicilio: 'domicilio', inicioActividades: 'inicio_actividades', puntoVenta: 'punto_venta', ambienteArca: 'ambiente_arca' };
    const sets: string[] = [];
    const valores: unknown[] = [actor.distribuidoraId];
    for (const [clave, valor] of Object.entries(datos)) {
      valores.push(valor);
      sets.push(`${columnas[clave]} = $${valores.length}`);
    }
    await this.pool.query(`UPDATE distribuidoras SET ${sets.join(', ')} WHERE id = $1`, valores);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'facturacion.configurar', entidad: 'distribuidora', entidadId: actor.distribuidoraId, datos: { ...datos }, ip });
    return this.aConfiguracion(await this.distribuidora(actor.distribuidoraId));
  }

  // ---------------------------------------------------------------- emisión

  /**
   * Emite la factura electrónica de un pedido entregado. En una sola transacción (con un bloqueo por punto de venta y
   * tipo, porque la numeración de ARCA es correlativa): pide a ARCA el último número, solicita el CAE del siguiente y
   * guarda el resultado. Si ARCA rechaza el comprobante o no responde, queda registrado como `error` con el motivo y se
   * puede reintentar; antes de reintentar se verifica con ARCA que el comprobante no haya quedado registrado.
   */
  async facturar(actor: UsuarioAutenticado, pedidoId: number, ip: string | null): Promise<Factura> {
    const dist = await this.distribuidora(actor.distribuidoraId);
    const faltan = this.faltantes(dist);
    if (faltan.length > 0) throw conflicto(`Antes de facturar completá los datos de la distribuidora: ${faltan.join(', ')}.`, 'FACTURACION_NO_CONFIGURADA');
    if (dist.condicion_iva !== 'responsable_inscripto' && dist.condicion_iva !== 'monotributo') {
      throw conflicto('Por ahora el sistema factura solo como responsable inscripto o monotributista.', 'CONDICION_IVA_NO_SOPORTADA');
    }

    const { rows: pedidos } = await this.pool.query(
      `SELECT p.id, p.numero, p.estado, p.total, c.id AS comercio_id, c.nombre, c.razon_social, c.cuit, c.condicion_iva, c.direccion
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id WHERE p.id = $1 AND p.distribuidora_id = $2`,
      [pedidoId, actor.distribuidoraId],
    );
    const pedido = pedidos[0];
    if (!pedido) throw noEncontrado('El pedido');
    if (pedido.estado !== 'entregado') throw conflicto('Solo se pueden facturar pedidos entregados.', 'PEDIDO_NO_ENTREGADO');

    const tipo = tipoDeFactura(dist.condicion_iva, pedido.condicion_iva as CondicionIva);
    if (!tipo) throw conflicto('No se puede determinar el tipo de factura.', 'CONDICION_IVA_NO_SOPORTADA');
    if (tipo === 'A' && !pedido.cuit) throw conflicto(`El comercio ${pedido.nombre} no tiene CUIT cargado: es necesario para una factura A.`, 'RECEPTOR_SIN_CUIT');

    const { rows: lineas } = await this.pool.query('SELECT alicuota_iva, subtotal_neto, subtotal_iva, subtotal FROM detalle_pedido WHERE pedido_id = $1', [pedidoId]);
    const total = aCentavos(pedido.total);
    const desglose = desglosarIva(lineas.map((l) => ({ alicuotaIva: Number(l.alicuota_iva), neto: aCentavos(l.subtotal_neto), iva: aCentavos(l.subtotal_iva) })));
    // La factura C no discrimina IVA: el neto es el total.
    const neto = tipo === 'C' ? total : desglose.reduce((s, d) => s + d.baseImponible, 0);
    const iva = tipo === 'C' ? 0 : desglose.reduce((s, d) => s + d.importe, 0);

    let emisor: EmisorArca;
    try {
      emisor = this.fabrica({ id: dist.id, cuit: dist.cuit, ambienteArca: dist.ambiente_arca });
    } catch (error) {
      if (error instanceof ErrorArca) throw conflicto(error.message, 'ARCA_NO_CONFIGURADO');
      throw error;
    }
    const codigoTipo = CODIGO_COMPROBANTE[tipo];
    const cuitReceptor = pedido.cuit ? soloDigitos(pedido.cuit) : null;
    const hoy = hoyArgentina(new Date());

    const cliente = await this.pool.connect();
    let facturaId: number;
    let falla: ErrorApp | null = null;
    try {
      await cliente.query('BEGIN');
      await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`factura:${dist.id}:${emisor.ambiente}:${dist.punto_venta}:${tipo}`]);

      const { rows: previas } = await cliente.query<{ id: number; estado: string }>('SELECT id, estado FROM facturas WHERE pedido_id = $1 AND NOT es_nota_credito ORDER BY id DESC FOR UPDATE', [pedidoId]);
      if (previas.some((f) => f.estado !== 'error' && f.estado !== 'anulada')) throw conflicto('El pedido ya tiene una factura.', 'FACTURA_YA_EMITIDA');
      const conError = previas.find((f) => f.estado === 'error');

      const datosFila = [dist.id, pedidoId, tipo, emisor.ambiente, dist.punto_venta, cuitReceptor ? pedido.cuit : null, pedido.razon_social ?? pedido.nombre, pedido.condicion_iva, pedido.direccion, aPesos(neto), aPesos(iva), aPesos(total)];
      if (conError) {
        facturaId = conError.id;
        await cliente.query(
          `UPDATE facturas SET tipo = $3, ambiente = $4, punto_venta = $5, receptor_cuit = $6, receptor_razon_social = $7, receptor_condicion_iva = $8, receptor_domicilio = $9,
             importe_neto = $10, importe_iva = $11, importe_total = $12, estado = 'pendiente', error_detalle = NULL WHERE id = $13 AND distribuidora_id = $1 AND pedido_id = $2`,
          [...datosFila, facturaId],
        );
      } else {
        const { rows } = await cliente.query<{ id: number }>(
          `INSERT INTO facturas (distribuidora_id, pedido_id, tipo, ambiente, punto_venta, receptor_cuit, receptor_razon_social, receptor_condicion_iva, receptor_domicilio, importe_neto, importe_iva, importe_total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          datosFila,
        );
        facturaId = rows[0]!.id;
      }

      const marcarError = async (detalle: string): Promise<void> => {
        await cliente.query("UPDATE facturas SET estado = 'error', error_detalle = $2 WHERE id = $1", [facturaId, detalle.slice(0, 1000)]);
      };

      let numero = 0;
      try {
        numero = (await emisor.ultimoAutorizado(dist.punto_venta!, codigoTipo)) + 1;
        const solicitud = {
          puntoVenta: dist.punto_venta!,
          tipoComprobante: codigoTipo,
          numero,
          fecha: hoy,
          tipoDocReceptor: cuitReceptor ? 80 : 99,
          nroDocReceptor: cuitReceptor ?? '0',
          condicionIvaReceptor: CODIGO_CONDICION_IVA[pedido.condicion_iva as CondicionIva],
          neto: aPesos(neto),
          iva: aPesos(iva),
          total: aPesos(total),
          alicuotas: tipo === 'C' ? [] : desglose.map((d) => ({ codigo: codigoAlicuota(d.alicuota), base: aPesos(d.baseImponible), importe: aPesos(d.importe) })),
        };
        let resultado: { cae: string | null; vencimientoCae: string | null; aprobado: boolean; mensajes: string[] };
        try {
          resultado = await emisor.solicitarCae(solicitud);
        } catch (error) {
          // Se cortó la comunicación: puede que ARCA sí haya registrado el comprobante. Se verifica antes de darlo por fallido.
          if (!(error instanceof ErrorArca && error.resultadoIncierto)) throw error;
          const existente = await emisor.consultar(dist.punto_venta!, codigoTipo, numero).catch(() => null);
          if (!existente) throw error;
          resultado = { aprobado: true, cae: existente.cae, vencimientoCae: existente.vencimientoCae, mensajes: [] };
        }

        if (resultado.aprobado && resultado.cae && resultado.vencimientoCae) {
          await cliente.query(
            `UPDATE facturas SET estado = 'emitida', numero = $2, fecha_emision = $3, cae = $4, cae_vencimiento = $5, error_detalle = NULL,
               fecha_vencimiento_pago = (SELECT fecha_vencimiento FROM movimientos_cuenta WHERE pedido_id = $6 AND origen = 'pedido') WHERE id = $1`,
            [facturaId, numero, hoy, resultado.cae, resultado.vencimientoCae, pedidoId],
          );
          if (tipo !== 'C') {
            for (const d of desglose) {
              await cliente.query('INSERT INTO factura_iva (factura_id, alicuota, base_imponible, importe) VALUES ($1, $2, $3, $4)', [facturaId, d.alicuota, aPesos(d.baseImponible), aPesos(d.importe)]);
            }
          }
        } else {
          const motivo = resultado.mensajes.length > 0 ? resultado.mensajes.join(' · ') : 'ARCA no autorizó el comprobante.';
          await marcarError(`ARCA rechazó el comprobante: ${motivo}`);
          falla = new ErrorApp(422, 'ARCA_RECHAZO', `ARCA rechazó el comprobante: ${motivo}`);
        }
      } catch (error) {
        if (!(error instanceof ErrorArca)) throw error;
        const incierto = error.resultadoIncierto;
        await marcarError(`${error.message}${incierto ? ` (número intentado: ${numero}; no se pudo confirmar si ARCA lo registró)` : ''}`);
        falla = new ErrorApp(502, 'ARCA_NO_DISPONIBLE', incierto ? `${error.message} Reintentá en unos minutos: el sistema verifica con ARCA antes de volver a emitir.` : error.message);
      }
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      cliente.release();
    }

    if (falla) {
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'factura.error', entidad: 'factura', entidadId: facturaId, datos: { pedidoId, motivo: (falla as ErrorApp).message }, ip });
      throw falla;
    }

    const factura = await this.obtener(actor, facturaId);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'factura.emitir', entidad: 'factura', entidadId: facturaId, datos: { pedidoId, tipo, numero: factura.numeroCompleto, ambiente: factura.ambiente }, ip });
    await this.notificaciones.notificar({
      distribuidoraId: actor.distribuidoraId,
      tipo: 'factura_emitida',
      titulo: `Emitimos tu factura ${tipo} ${factura.numeroCompleto}`,
      mensaje: `Pedido #${pedido.numero} · ${formatearImporte(factura.importeTotal)}. Podés descargarla desde Mi cuenta.`,
      link: '/cuenta',
      destino: { comercioId: pedido.comercio_id },
      email: true,
    });
    return factura;
  }

  /**
   * Anula una factura emitida. ARCA no permite borrar un comprobante autorizado: se emite una nota de crédito (del mismo
   * tipo y por el mismo importe) que lo compensa, asociada a la factura. La factura queda «anulada», el pedido vuelve a
   * estar pendiente de facturar (se puede emitir una nueva, por ejemplo con los datos corregidos) y se avisa al comercio.
   * No toca la cuenta corriente: la deuda es del pedido entregado, no de la factura.
   */
  async anular(actor: UsuarioAutenticado, facturaId: number, motivo: string, ip: string | null): Promise<Factura> {
    const dist = await this.distribuidora(actor.distribuidoraId);
    const { rows: filas } = await this.pool.query(
      `SELECT f.*, p.numero AS pedido_numero, p.comercio_id FROM facturas f JOIN pedidos p ON p.id = f.pedido_id WHERE f.id = $1 AND f.distribuidora_id = $2`,
      [facturaId, actor.distribuidoraId],
    );
    const original = filas[0];
    if (!original) throw noEncontrado('La factura');
    if (original.es_nota_credito) throw conflicto('Una nota de crédito no se puede anular.', 'FACTURA_NO_ANULABLE');
    if (original.estado === 'anulada') throw conflicto('La factura ya está anulada.', 'FACTURA_YA_ANULADA');
    if (original.estado !== 'emitida') throw conflicto('Solo se puede anular una factura que ya fue emitida.', 'FACTURA_NO_ANULABLE');

    let emisor: EmisorArca;
    try {
      emisor = this.fabrica({ id: dist.id, cuit: dist.cuit, ambienteArca: dist.ambiente_arca });
    } catch (error) {
      if (error instanceof ErrorArca) throw conflicto(error.message, 'ARCA_NO_CONFIGURADO');
      throw error;
    }
    if (emisor.ambiente !== original.ambiente) {
      throw conflicto(`La factura se emitió en el ambiente «${original.ambiente}» y ahora el sistema está en «${emisor.ambiente}»: volvé a ese ambiente para anularla.`, 'FACTURA_OTRO_AMBIENTE');
    }
    const tipo = original.tipo as TipoFactura;
    const codigoNota = CODIGO_NOTA_CREDITO[tipo];
    const cuitReceptor = original.receptor_cuit ? soloDigitos(original.receptor_cuit) : null;
    const hoy = hoyArgentina(new Date());

    const cliente = await this.pool.connect();
    let notaId: number;
    let falla: ErrorApp | null = null;
    try {
      await cliente.query('BEGIN');
      await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`factura:${dist.id}:${emisor.ambiente}:${original.punto_venta}:${tipo}:nota`]);
      // Con la factura bloqueada, se vuelve a mirar su estado (otro pedido de anulación pudo adelantarse).
      const { rows: bloqueada } = await cliente.query<{ estado: string }>('SELECT estado FROM facturas WHERE id = $1 FOR UPDATE', [facturaId]);
      if (bloqueada[0]!.estado === 'anulada') throw conflicto('La factura ya está anulada.', 'FACTURA_YA_ANULADA');
      if (bloqueada[0]!.estado !== 'emitida') throw conflicto('Solo se puede anular una factura que ya fue emitida.', 'FACTURA_NO_ANULABLE');

      const { rows: previas } = await cliente.query<{ id: number; estado: string }>('SELECT id, estado FROM facturas WHERE factura_asociada_id = $1 FOR UPDATE', [facturaId]);
      const datos = [dist.id, original.pedido_id, tipo, emisor.ambiente, original.punto_venta, original.receptor_cuit, original.receptor_razon_social, original.receptor_condicion_iva, original.receptor_domicilio, original.importe_neto, original.importe_iva, original.importe_total];
      if (previas[0]) {
        notaId = previas[0].id;
        await cliente.query(
          "UPDATE facturas SET estado = 'pendiente', error_detalle = NULL, ambiente = $2, punto_venta = $3 WHERE id = $4 AND distribuidora_id = $1",
          [dist.id, emisor.ambiente, original.punto_venta, notaId],
        );
      } else {
        const { rows } = await cliente.query<{ id: number }>(
          `INSERT INTO facturas (distribuidora_id, pedido_id, tipo, ambiente, punto_venta, receptor_cuit, receptor_razon_social, receptor_condicion_iva, receptor_domicilio, importe_neto, importe_iva, importe_total, es_nota_credito, factura_asociada_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE, $13) RETURNING id`,
          [...datos, facturaId],
        );
        notaId = rows[0]!.id;
      }

      const marcarError = async (detalle: string): Promise<void> => {
        await cliente.query("UPDATE facturas SET estado = 'error', error_detalle = $2 WHERE id = $1", [notaId, detalle.slice(0, 1000)]);
      };

      let numero = 0;
      try {
        numero = (await emisor.ultimoAutorizado(original.punto_venta, codigoNota)) + 1;
        const { rows: alicuotas } = await cliente.query<{ alicuota: string; base_imponible: string; importe: string }>('SELECT alicuota, base_imponible, importe FROM factura_iva WHERE factura_id = $1 ORDER BY alicuota', [facturaId]);
        const solicitud = {
          puntoVenta: original.punto_venta as number,
          tipoComprobante: codigoNota,
          numero,
          fecha: hoy,
          tipoDocReceptor: cuitReceptor ? 80 : 99,
          nroDocReceptor: cuitReceptor ?? '0',
          condicionIvaReceptor: CODIGO_CONDICION_IVA[original.receptor_condicion_iva as CondicionIva],
          neto: original.importe_neto as string,
          iva: original.importe_iva as string,
          total: original.importe_total as string,
          alicuotas: alicuotas.map((a) => ({ codigo: codigoAlicuota(Number(a.alicuota)), base: a.base_imponible, importe: a.importe })),
          comprobanteAsociado: { tipoComprobante: CODIGO_COMPROBANTE[tipo], puntoVenta: original.punto_venta as number, numero: original.numero as number, cuit: soloDigitos(dist.cuit!) },
        };
        let resultado: { cae: string | null; vencimientoCae: string | null; aprobado: boolean; mensajes: string[] };
        try {
          resultado = await emisor.solicitarCae(solicitud);
        } catch (error) {
          // Se cortó la comunicación: se verifica si ARCA llegó a registrar la nota antes de darla por fallida.
          if (!(error instanceof ErrorArca && error.resultadoIncierto)) throw error;
          const existente = await emisor.consultar(original.punto_venta, codigoNota, numero).catch(() => null);
          if (!existente) throw error;
          resultado = { aprobado: true, cae: existente.cae, vencimientoCae: existente.vencimientoCae, mensajes: [] };
        }
        if (resultado.aprobado && resultado.cae && resultado.vencimientoCae) {
          await cliente.query("UPDATE facturas SET estado = 'emitida', numero = $2, fecha_emision = $3, cae = $4, cae_vencimiento = $5, error_detalle = NULL WHERE id = $1", [notaId, numero, hoy, resultado.cae, resultado.vencimientoCae]);
          for (const a of alicuotas) await cliente.query('INSERT INTO factura_iva (factura_id, alicuota, base_imponible, importe) VALUES ($1, $2, $3, $4)', [notaId, a.alicuota, a.base_imponible, a.importe]);
          await cliente.query("UPDATE facturas SET estado = 'anulada', anulada_en = NOW(), motivo_anulacion = $2 WHERE id = $1", [facturaId, motivo]);
        } else {
          const detalle = resultado.mensajes.length > 0 ? resultado.mensajes.join(' · ') : 'ARCA no autorizó la nota de crédito.';
          await marcarError(`ARCA rechazó la nota de crédito: ${detalle}`);
          falla = new ErrorApp(422, 'ARCA_RECHAZO', `ARCA rechazó la nota de crédito: ${detalle}`);
        }
      } catch (error) {
        if (!(error instanceof ErrorArca)) throw error;
        const incierto = error.resultadoIncierto;
        await marcarError(`${error.message}${incierto ? ` (número intentado: ${numero}; no se pudo confirmar si ARCA lo registró)` : ''}`);
        falla = new ErrorApp(502, 'ARCA_NO_DISPONIBLE', incierto ? `${error.message} Reintentá en unos minutos: el sistema verifica con ARCA antes de volver a emitir.` : error.message);
      }
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      cliente.release();
    }

    if (falla) {
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'factura.error_anulacion', entidad: 'factura', entidadId: facturaId, datos: { motivo: (falla as ErrorApp).message }, ip });
      throw falla;
    }

    const factura = await this.obtener(actor, facturaId);
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'factura.anular',
      entidad: 'factura',
      entidadId: facturaId,
      datos: { pedidoId: original.pedido_id, factura: numeroDeComprobante(original.punto_venta, original.numero), notaDeCredito: factura.notaCredito?.numeroCompleto ?? null, motivo },
      ip,
    });
    await this.notificaciones.notificar({
      distribuidoraId: actor.distribuidoraId,
      tipo: 'factura_anulada',
      titulo: `Anulamos tu factura ${tipo} ${numeroDeComprobante(original.punto_venta, original.numero)}`,
      mensaje: `Pedido #${original.pedido_numero} · ${formatearImporte(original.importe_total)}. Motivo: ${motivo}. Emitimos la nota de crédito ${factura.notaCredito?.numeroCompleto ?? ''}; podés verla en Mi cuenta.`,
      link: '/cuenta',
      destino: { comercioId: original.comercio_id },
      email: true,
    });
    return factura;
  }

  // ---------------------------------------------------------------- consultas

  /** Un comercio solo ve sus facturas emitidas; el personal con permiso ve todas. */
  private alcance(actor: UsuarioAutenticado): { comercioId: number | null; soloEmitidas: boolean } {
    if (actor.rol === 'comercio') {
      if (!actor.comercioId) throw prohibido();
      return { comercioId: actor.comercioId, soloEmitidas: true };
    }
    return { comercioId: null, soloEmitidas: false };
  }

  async listar(actor: UsuarioAutenticado, f: FiltrosFacturas): Promise<Pagina<Factura>> {
    const { comercioId, soloEmitidas } = this.alcance(actor);
    const condiciones = ['f.distribuidora_id = $1', 'NOT f.es_nota_credito'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (cond: (m: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(cond(`$${valores.length}`));
    };
    if (soloEmitidas) condiciones.push("f.estado IN ('emitida', 'anulada')");
    const filtroComercio = comercioId ?? f.comercioId;
    if (filtroComercio) agregar((m) => `p.comercio_id = ${m}`, filtroComercio);
    if (f.estado && !soloEmitidas) agregar((m) => `f.estado = ${m}`, f.estado);
    if (f.desde) agregar((m) => `f.creado_en >= ${m}::timestamptz`, inicioDelDia(f.desde));
    if (f.hasta) agregar((m) => `f.creado_en < ${m}::timestamptz`, inicioDelDiaSiguiente(f.hasta));
    if (f.buscar) {
      const numero = /^#?\d{1,9}$/.test(f.buscar) ? Number(f.buscar.replace('#', '')) : null;
      if (numero !== null) agregar((m) => `(p.numero = ${m} OR f.numero = ${m})`, numero);
      else agregar((m) => `c.nombre ILIKE ${m}`, `%${escaparLike(f.buscar!)}%`);
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);
    const { rows } = await this.pool.query(
      `SELECT ${COLUMNAS_FACTURA}, COUNT(*) OVER() AS total_filas
       FROM ${DESDE_FACTURA}
       WHERE ${condiciones.join(' AND ')} ORDER BY f.creado_en DESC, f.id DESC LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return armarPagina(rows.map(aFactura), rows[0] ? Number(rows[0].total_filas) : 0, f.pagina, f.limite);
  }

  /** Pedidos entregados que todavía no tienen una factura emitida. */
  async pendientes(actor: UsuarioAutenticado, f: FiltrosPendientes): Promise<Pagina<PedidoPendiente>> {
    const condiciones = ["p.distribuidora_id = $1", "p.estado = 'entregado'", "NOT EXISTS (SELECT 1 FROM facturas x WHERE x.pedido_id = p.id AND NOT x.es_nota_credito AND x.estado NOT IN ('error', 'anulada'))"];
    const valores: unknown[] = [actor.distribuidoraId];
    if (f.buscar) {
      const numero = /^#?\d{1,9}$/.test(f.buscar) ? Number(f.buscar.replace('#', '')) : null;
      valores.push(numero !== null ? numero : `%${escaparLike(f.buscar)}%`);
      condiciones.push(numero !== null ? `p.numero = $${valores.length}` : `c.nombre ILIKE $${valores.length}`);
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);
    const { rows } = await this.pool.query(
      `SELECT p.id, p.numero, p.total, c.id AS comercio_id, c.nombre, c.condicion_iva,
              (SELECT MAX(h.creado_en) FROM pedido_estados_historial h WHERE h.pedido_id = p.id AND h.estado_nuevo = 'entregado') AS entregado_en,
              (SELECT x.error_detalle FROM facturas x WHERE x.pedido_id = p.id AND x.estado = 'error' ORDER BY x.id DESC LIMIT 1) AS error_detalle,
              COUNT(*) OVER() AS total_filas
       FROM pedidos p JOIN comercios c ON c.id = p.comercio_id
       WHERE ${condiciones.join(' AND ')} ORDER BY entregado_en DESC NULLS LAST, p.id DESC LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    // El tipo de factura no se elige: lo definen la condición frente al IVA de la distribuidora y la del comercio.
    const emisor = (await this.distribuidora(actor.distribuidoraId)).condicion_iva;
    const datos: PedidoPendiente[] = rows.map((r) => ({
      pedidoId: r.id,
      numero: r.numero,
      comercio: { id: r.comercio_id, nombre: r.nombre, condicionIva: r.condicion_iva },
      tipoPrevisto: emisor && r.condicion_iva ? tipoDeFactura(emisor, r.condicion_iva) : null,
      total: r.total,
      entregadoEn: r.entregado_en,
      errorDetalle: r.error_detalle,
    }));
    return armarPagina(datos, rows[0] ? Number(rows[0].total_filas) : 0, f.pagina, f.limite);
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<Factura> {
    const { comercioId, soloEmitidas } = this.alcance(actor);
    const { rows } = await this.pool.query(
      `SELECT ${COLUMNAS_FACTURA} FROM ${DESDE_FACTURA}
       WHERE f.id = $1 AND f.distribuidora_id = $2 ${comercioId ? 'AND p.comercio_id = $3' : ''} ${soloEmitidas ? "AND f.estado IN ('emitida', 'anulada')" : ''}`,
      comercioId ? [id, actor.distribuidoraId, comercioId] : [id, actor.distribuidoraId],
    );
    // Una factura ajena (de otro comercio o de otra distribuidora) se trata como inexistente.
    if (!rows[0]) throw noEncontrado('La factura');
    return aFactura(rows[0]);
  }

  /** Datos para el PDF: solo de facturas emitidas. */
  async datosParaPdf(actor: UsuarioAutenticado, id: number): Promise<DatosPdf> {
    const factura = await this.obtener(actor, id);
    if (factura.estado !== 'emitida' && factura.estado !== 'anulada') throw conflicto('La factura todavía no fue emitida.', 'FACTURA_NO_EMITIDA');
    const dist = await this.distribuidora(actor.distribuidoraId);
    const { rows: cabecera } = await this.pool.query('SELECT receptor_cuit, receptor_razon_social, receptor_condicion_iva, receptor_domicilio, fecha_vencimiento_pago::text AS vence FROM facturas WHERE id = $1', [id]);
    const { rows: lineas } = await this.pool.query(
      `SELECT pr.codigo, pr.nombre, d.cantidad, d.precio_unitario, d.precio_unitario_neto, d.alicuota_iva, d.subtotal_neto, d.subtotal_iva, d.subtotal
       FROM detalle_pedido d JOIN productos pr ON pr.id = d.producto_id WHERE d.pedido_id = $1 ORDER BY d.id`,
      [factura.pedidoId],
    );
    const { rows: iva } = await this.pool.query('SELECT alicuota, base_imponible, importe FROM factura_iva WHERE factura_id = $1 ORDER BY alicuota', [id]);
    const c = cabecera[0];
    return {
      factura,
      emisor: { razonSocial: dist.razon_social ?? dist.nombre, cuit: dist.cuit ?? '', condicionIva: dist.condicion_iva!, domicilio: dist.domicilio ?? '', inicioActividades: dist.inicio_actividades },
      receptor: { razonSocial: c.receptor_razon_social, cuit: c.receptor_cuit, condicionIva: c.receptor_condicion_iva, domicilio: c.receptor_domicilio },
      lineas: lineas.map((l) => ({ codigo: l.codigo, nombre: l.nombre, cantidad: l.cantidad, precioUnitario: l.precio_unitario, precioUnitarioNeto: l.precio_unitario_neto, alicuotaIva: Number(l.alicuota_iva), subtotalNeto: l.subtotal_neto, subtotalIva: l.subtotal_iva, subtotal: l.subtotal })),
      iva: iva.map((i) => ({ alicuota: Number(i.alicuota), base: i.base_imponible, importe: i.importe })),
      vencimientoPago: c.vence,
    };
  }
}
