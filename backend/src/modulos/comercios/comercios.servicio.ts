import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import { proximaFechaDeEntrega } from '../../dominio/entregas.js';
import { hoyArgentina } from '../../dominio/fechas.js';
import type { Cliente, Pool } from '../../db/pool.js';
import { enTransaccion } from '../../db/pool.js';
import { conflicto, datosInvalidos, ErrorApp, noEncontrado, prohibido } from '../../errores.js';
import { carteraDe, tienePermiso, type Rol } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import { notificadorNulo, type Notificador } from '../../servicios/notificaciones.js';
import { geocodificadorNulo, type Geocodificador } from '../../servicios/geocodificador.js';
import { armarPagina, escaparLike, type Pagina } from '../../utilidades/esquemas.js';
import type { CondicionIva, DatosAsignarZona, DatosCrearComercio, DatosEditarComercio, FiltrosComercios } from './comercios.esquemas.js';

export interface Cuenta {
  /** Lo que el comercio debe hoy (débitos − créditos). */
  saldo: string;
  /** Parte de la deuda cuyo plazo de pago ya pasó. */
  vencido: string;
  /** null = sin tope; "0.00" = solo contado. */
  limiteCredito: string | null;
  /** Crédito que le queda (null si no tiene tope). Puede ser negativo si se pasó. */
  creditoDisponible: string | null;
  excedido: boolean;
}

export interface Comercio {
  id: number;
  nombre: string;
  razonSocial: string | null;
  cuit: string | null;
  condicionIva: CondicionIva;
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  contacto: string | null;
  zona: { id: number; nombre: string } | null;
  /** Preventista que atiende al comercio (null = sin asignar). */
  preventista: { id: number; nombre: string } | null;
  /** Dónde está en el mapa (null = todavía sin ubicar). */
  ubicacion: Ubicacion | null;
  activo: boolean;
  creadoEn: Date;
  /** Solo para quien puede ver cuentas corrientes (administrador, vendedor, repartidor). */
  cuenta?: Cuenta;
}

export interface Ubicacion {
  latitud: number;
  longitud: number;
  /** «automatica» = la buscó el sistema por la dirección; «manual» = la fijó una persona en el mapa. */
  origen: 'automatica' | 'manual';
}

export interface ComercioEnMapa {
  id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  zona: { id: number; nombre: string } | null;
  ubicacion: Ubicacion;
  /** Solo para quien puede ver cuentas. */
  deudaVencida?: boolean;
}

export interface MapaDeComercios {
  /** Punto de salida del reparto (el depósito de la distribuidora). */
  salida: { latitud: number; longitud: number } | null;
  /** Domicilio comercial de la distribuidora (con el que se ubica el depósito). */
  domicilio: string | null;
  /** Dirección propia del depósito, si es distinta del domicilio comercial. */
  domicilioDeposito: string | null;
  comercios: ComercioEnMapa[];
  /** Comercios activos que todavía no tienen ubicación. */
  sinUbicacion: number;
  /** Cuáles son (hasta 100), para poder ir a corregirlos; con `conDireccion` se sabe si falta la dirección o no se la encontró. */
  sinUbicar: { id: number; nombre: string; conDireccion: boolean }[];
}

export interface UsuarioDeComercio {
  id: number;
  nombre: string;
  email: string;
  activo: boolean;
  debeCambiarPassword: boolean;
  ultimoAccesoEn: Date | null;
}

export interface ComercioDetalle extends Comercio {
  zonaDetalle: { id: number; nombre: string; diasEntrega: number[]; proximaEntrega: string | null } | null;
  estadisticas: { pedidosEntregados: number; totalComprado: string; ultimoPedido: Date | null; ultimoPedidoId: number | null; pedidosAbiertos: number };
  /** Solo para quien gestiona usuarios (administrador). */
  usuarios?: UsuarioDeComercio[];
}

type Fila = {
  id: number;
  nombre: string;
  razon_social: string | null;
  cuit: string | null;
  condicion_iva: CondicionIva;
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  contacto: string | null;
  limite_credito: string | null;
  zona_id: number | null;
  zona_nombre: string | null;
  preventista_id: number | null;
  preventista_nombre: string | null;
  latitud: string | null;
  longitud: string | null;
  ubicacion_origen: 'automatica' | 'manual' | null;
  activo: boolean;
  creado_en: Date;
  saldo: string | null;
  vencido: string | null;
  total?: string;
};

const SELECT = `
  SELECT c.id, c.nombre, c.razon_social, c.cuit, c.condicion_iva, c.direccion, c.telefono, c.email, c.contacto,
         c.limite_credito, c.zona_id, z.nombre AS zona_nombre, c.preventista_id, pv.nombre AS preventista_nombre, c.latitud, c.longitud, c.ubicacion_origen, c.activo, c.creado_en, s.saldo, s.vencido
  FROM comercios c
  LEFT JOIN zonas z ON z.id = c.zona_id
  LEFT JOIN usuarios pv ON pv.id = c.preventista_id
  LEFT JOIN saldos_comercio s ON s.comercio_id = c.id`;

const ESTADOS_ABIERTOS = "('pendiente', 'revisar', 'confirmado', 'preparado')";

const COLUMNAS_EDITABLES: Record<keyof DatosEditarComercio, string> = {
  nombre: 'nombre',
  razonSocial: 'razon_social',
  cuit: 'cuit',
  condicionIva: 'condicion_iva',
  direccion: 'direccion',
  telefono: 'telefono',
  email: 'email',
  contacto: 'contacto',
  zonaId: 'zona_id',
  preventistaId: 'preventista_id',
  limiteCredito: 'limite_credito',
  activo: 'activo',
  latitud: 'latitud',
  longitud: 'longitud',
};

const ORDENES = { nombre: 'c.nombre', saldo: 's.saldo', vencido: 's.vencido', alta: 'c.creado_en' } as const;

const codigoPg = (error: unknown): string | undefined => (error as { code?: string }).code;
const restoDe = (c: { constraint?: string }): string => c.constraint ?? '';

/** Calcula el estado de crédito de un comercio a partir de su saldo y su límite. */
export function calcularCuenta(saldo: string, vencido: string, limiteCredito: string | null): Cuenta {
  const saldoCent = pesosACentavos(saldo);
  const limiteCent = limiteCredito === null ? null : pesosACentavos(limiteCredito);
  return {
    saldo: centavosAPesos(saldoCent),
    vencido: centavosAPesos(pesosACentavos(vencido)),
    limiteCredito: limiteCent === null ? null : centavosAPesos(limiteCent),
    creditoDisponible: limiteCent === null ? null : centavosAPesos(limiteCent - saldoCent),
    excedido: limiteCent !== null && saldoCent > limiteCent,
  };
}

function aUbicacion(f: Pick<Fila, 'latitud' | 'longitud' | 'ubicacion_origen'>): Ubicacion | null {
  return f.latitud !== null && f.longitud !== null ? { latitud: Number(f.latitud), longitud: Number(f.longitud), origen: f.ubicacion_origen ?? 'automatica' } : null;
}

function aComercio(f: Fila, verCuenta: boolean): Comercio {
  return {
    id: f.id,
    nombre: f.nombre,
    razonSocial: f.razon_social,
    cuit: f.cuit,
    condicionIva: f.condicion_iva,
    direccion: f.direccion,
    telefono: f.telefono,
    email: f.email,
    contacto: f.contacto,
    zona: f.zona_id ? { id: f.zona_id, nombre: f.zona_nombre ?? '' } : null,
    preventista: f.preventista_id ? { id: f.preventista_id, nombre: f.preventista_nombre ?? '' } : null,
    ubicacion: aUbicacion(f),
    activo: f.activo,
    creadoEn: f.creado_en,
    ...(verCuenta ? { cuenta: calcularCuenta(f.saldo ?? '0', f.vencido ?? '0', f.limite_credito) } : {}),
  };
}

/** ¿Este rol puede ver saldos y límites de crédito? El preventista los ve solo de su cartera (es lo único que puede ver). */
const puedeVerCuenta = (rol: Rol): boolean => tienePermiso(rol, 'cuenta:ver_todas') || tienePermiso(rol, 'pagos:registrar') || rol === 'preventista';

export class ServicioComercios {
  constructor(
    private readonly pool: Pool,
    private readonly geocodificador: Geocodificador = geocodificadorNulo,
    private readonly notificaciones: Notificador = notificadorNulo,
  ) {}

  /** Le avisa al preventista que le asignaron comercios (un solo aviso, con el nombre si es uno solo). */
  private async avisarAsignacion(actor: UsuarioAutenticado, preventistaId: number, nombres: string[], zona?: string): Promise<void> {
    if (nombres.length === 0) return;
    const uno = nombres.length === 1;
    await this.notificaciones.notificar({
      distribuidoraId: actor.distribuidoraId,
      tipo: 'comercio_asignado',
      titulo: uno ? `Te asignaron a ${nombres[0]}` : `Te asignaron ${nombres.length} comercios${zona ? ` de ${zona}` : ''}`,
      mensaje: uno ? 'Ya figura en tu cartera: lo ves en tu ruta de visitas.' : 'Ya figuran en tu cartera: los ves en tu ruta de visitas.',
      link: '/',
      destino: { usuarioIds: [preventistaId] },
      excluirUsuarioId: actor.id,
    });
  }

  /**
   * Asigna (o quita) el preventista de todos los comercios activos de una zona. Por defecto solo toca los que todavía no
   * tienen preventista, para no pisar las asignaciones hechas a mano; con `soloSinPreventista: false` los cambia todos.
   */
  async asignarZona(actor: UsuarioAutenticado, d: DatosAsignarZona, ip: string | null): Promise<{ asignados: number; zona: string }> {
    const { rows: zonas } = await this.pool.query<{ nombre: string }>('SELECT nombre FROM zonas WHERE id = $1 AND distribuidora_id = $2', [d.zonaId, actor.distribuidoraId]);
    if (!zonas[0]) throw noEncontrado('La zona');
    if (d.preventistaId) await this.validarPreventista(this.pool, actor.distribuidoraId, d.preventistaId);
    const { rows } = await this.pool.query<{ id: number; nombre: string }>(
      `UPDATE comercios SET preventista_id = $3
       WHERE distribuidora_id = $1 AND zona_id = $2 AND activo AND preventista_id IS DISTINCT FROM $3
         AND ($4::boolean = FALSE OR preventista_id IS NULL)
       RETURNING id, nombre`,
      [actor.distribuidoraId, d.zonaId, d.preventistaId, d.soloSinPreventista],
    );
    if (rows.length > 0) {
      await registrarAuditoria(this.pool, {
        distribuidoraId: actor.distribuidoraId,
        usuarioId: actor.id,
        accion: 'comercio.asignar_zona',
        entidad: 'zona',
        entidadId: d.zonaId,
        datos: { preventistaId: d.preventistaId, comercios: rows.map((c) => c.id), soloSinPreventista: d.soloSinPreventista },
        ip,
      });
      if (d.preventistaId) await this.avisarAsignacion(actor, d.preventistaId, rows.map((c) => c.nombre), zonas[0].nombre);
    }
    return { asignados: rows.length, zona: zonas[0].nombre };
  }

  async listar(actor: UsuarioAutenticado, f: FiltrosComercios): Promise<Pagina<Comercio>> {
    const verCuenta = puedeVerCuenta(actor.rol);
    if (!verCuenta && (f.deuda || f.orden === 'saldo' || f.orden === 'vencido')) throw prohibido();

    const condiciones = ['c.distribuidora_id = $1'];
    const valores: unknown[] = [actor.distribuidoraId];
    const agregar = (condicion: (marcador: string) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(condicion(`$${valores.length}`));
    };
    const cartera = carteraDe(actor);
    if (cartera !== null) agregar((m) => `c.preventista_id = ${m}`, cartera);
    if (f.preventistaId === 'sin') condiciones.push('c.preventista_id IS NULL');
    else if (f.preventistaId) agregar((m) => `c.preventista_id = ${m}`, f.preventistaId);
    if (f.estado === 'activos') condiciones.push('c.activo');
    if (f.estado === 'inactivos') condiciones.push('NOT c.activo');
    if (f.zonaId === 'sin') condiciones.push('c.zona_id IS NULL');
    else if (f.zonaId) agregar((m) => `c.zona_id = ${m}`, f.zonaId);
    if (f.condicionIva) agregar((m) => `c.condicion_iva = ${m}`, f.condicionIva);
    if (f.deuda === 'con_saldo') condiciones.push('s.saldo > 0');
    if (f.deuda === 'vencida') condiciones.push('s.vencido > 0');
    if (f.buscar) {
      agregar(
        (m) => `(c.nombre ILIKE ${m} OR c.razon_social ILIKE ${m} OR c.cuit ILIKE ${m} OR c.direccion ILIKE ${m} OR c.contacto ILIKE ${m})`,
        `%${escaparLike(f.buscar!)}%`,
      );
    }
    valores.push(f.limite, (f.pagina - 1) * f.limite);

    const { rows } = await this.pool.query<Fila>(
      `${SELECT.replace('s.vencido', 's.vencido, COUNT(*) OVER() AS total')}
       WHERE ${condiciones.join(' AND ')}
       ORDER BY ${ORDENES[f.orden]} ${f.direccion === 'desc' ? 'DESC' : 'ASC'}, c.id
       LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return armarPagina(rows.map((r) => aComercio(r, verCuenta)), rows[0]?.total ? Number(rows[0].total) : 0, f.pagina, f.limite);
  }

  async obtener(actor: UsuarioAutenticado, id: number): Promise<ComercioDetalle> {
    const fila = await this.buscar(this.pool, actor.distribuidoraId, id);
    // Un comercio fuera de la cartera del preventista se trata como inexistente.
    const cartera = carteraDe(actor);
    if (cartera !== null && fila.preventista_id !== cartera) throw noEncontrado('El comercio');
    const base = aComercio(fila, puedeVerCuenta(actor.rol));

    const { rows: est } = await this.pool.query(
      `SELECT COUNT(*) FILTER (WHERE estado = 'entregado') AS entregados,
              COALESCE(SUM(total) FILTER (WHERE estado = 'entregado'), 0) AS comprado,
              MAX(creado_en) AS ultimo,
              (SELECT u.id FROM pedidos u WHERE u.comercio_id = $1 AND u.distribuidora_id = $2 ORDER BY u.creado_en DESC, u.id DESC LIMIT 1) AS ultimo_id,
              COUNT(*) FILTER (WHERE estado IN ${ESTADOS_ABIERTOS}) AS abiertos
       FROM pedidos WHERE comercio_id = $1 AND distribuidora_id = $2`,
      [id, actor.distribuidoraId],
    );
    const detalle: ComercioDetalle = {
      ...base,
      zonaDetalle: null,
      estadisticas: {
        pedidosEntregados: Number(est[0].entregados),
        totalComprado: centavosAPesos(pesosACentavos(est[0].comprado)),
        ultimoPedido: est[0].ultimo,
        ultimoPedidoId: est[0].ultimo_id === null ? null : Number(est[0].ultimo_id),
        pedidosAbiertos: Number(est[0].abiertos),
      },
    };

    if (fila.zona_id) {
      const { rows: zona } = await this.pool.query('SELECT id, nombre, dias_entrega FROM zonas WHERE id = $1 AND distribuidora_id = $2', [fila.zona_id, actor.distribuidoraId]);
      if (zona[0]) {
        const dias = (zona[0].dias_entrega as number[]).map(Number);
        detalle.zonaDetalle = { id: zona[0].id, nombre: zona[0].nombre, diasEntrega: dias, proximaEntrega: proximaFechaDeEntrega(dias, hoyArgentina(new Date())) };
      }
    }
    if (tienePermiso(actor.rol, 'usuarios:gestionar')) {
      const { rows: usuarios } = await this.pool.query(
        `SELECT id, nombre, email, activo, debe_cambiar_password, ultimo_acceso_en
         FROM usuarios WHERE comercio_id = $1 AND distribuidora_id = $2 ORDER BY nombre, id`,
        [id, actor.distribuidoraId],
      );
      detalle.usuarios = usuarios.map((u) => ({ id: u.id, nombre: u.nombre, email: u.email, activo: u.activo, debeCambiarPassword: u.debe_cambiar_password, ultimoAccesoEn: u.ultimo_acceso_en }));
    }
    return detalle;
  }

  /** El propio comercio del usuario (rol comercio): su zona con la próxima entrega y el estado de su cuenta. */
  async miComercio(actor: UsuarioAutenticado): Promise<{ id: number; nombre: string; zona: ComercioDetalle['zonaDetalle']; cuenta: Cuenta }> {
    if (actor.rol !== 'comercio' || !actor.comercioId) throw prohibido();
    const fila = await this.buscar(this.pool, actor.distribuidoraId, actor.comercioId);
    let zona: ComercioDetalle['zonaDetalle'] = null;
    if (fila.zona_id) {
      const { rows } = await this.pool.query('SELECT id, nombre, dias_entrega FROM zonas WHERE id = $1 AND distribuidora_id = $2', [fila.zona_id, actor.distribuidoraId]);
      if (rows[0]) {
        const dias = (rows[0].dias_entrega as number[]).map(Number);
        zona = { id: rows[0].id, nombre: rows[0].nombre, diasEntrega: dias, proximaEntrega: proximaFechaDeEntrega(dias, hoyArgentina(new Date())) };
      }
    }
    return { id: fila.id, nombre: fila.nombre, zona, cuenta: calcularCuenta(fila.saldo ?? '0', fila.vencido ?? '0', fila.limite_credito) };
  }

  async crear(actor: UsuarioAutenticado, d: DatosCrearComercio, ip: string | null): Promise<ComercioDetalle> {
    this.validarCuitSegunCondicion(d.condicionIva, d.cuit ?? null);
    if (d.preventistaId) await this.validarPreventista(this.pool, actor.distribuidoraId, d.preventistaId);
    let id: number;
    try {
      const { rows } = await this.pool.query<{ id: number }>(
        `INSERT INTO comercios (distribuidora_id, zona_id, nombre, razon_social, cuit, condicion_iva, direccion, telefono, email, contacto, limite_credito, preventista_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [actor.distribuidoraId, d.zonaId ?? null, d.nombre, d.razonSocial ?? null, d.cuit ?? null, d.condicionIva, d.direccion ?? null, d.telefono ?? null, d.email ?? null, d.contacto ?? null, d.limiteCredito ?? null, d.preventistaId ?? null],
      );
      id = rows[0]!.id;
    } catch (error) {
      this.traducir(error);
    }
    await registrarAuditoria(this.pool, {
      distribuidoraId: actor.distribuidoraId,
      usuarioId: actor.id,
      accion: 'comercio.crear',
      entidad: 'comercio',
      entidadId: id,
      datos: { nombre: d.nombre, cuit: d.cuit ?? null, condicionIva: d.condicionIva, limiteCredito: d.limiteCredito ?? null, zonaId: d.zonaId ?? null, preventistaId: d.preventistaId ?? null },
      ip,
    });
    if (d.preventistaId) await this.avisarAsignacion(actor, d.preventistaId, [d.nombre]);
    // Se busca su lugar en el mapa por la dirección (si falla, se puede ubicar después).
    if (d.direccion) await this.ubicarSiPuede(actor.distribuidoraId, id, d.direccion);
    return this.obtener(actor, id);
  }

  async editar(actor: UsuarioAutenticado, id: number, cambios: DatosEditarComercio, ip: string | null): Promise<ComercioDetalle> {
    const resultado = await enTransaccion(this.pool, async (c) => {
      const actual = await this.buscar(c, actor.distribuidoraId, id, true);
      const actualPorCampo: Record<keyof DatosEditarComercio, unknown> = {
        nombre: actual.nombre,
        razonSocial: actual.razon_social,
        cuit: actual.cuit,
        condicionIva: actual.condicion_iva,
        direccion: actual.direccion,
        telefono: actual.telefono,
        email: actual.email,
        contacto: actual.contacto,
        zonaId: actual.zona_id,
        preventistaId: actual.preventista_id,
        limiteCredito: actual.limite_credito,
        activo: actual.activo,
        latitud: actual.latitud === null ? null : Number(actual.latitud),
        longitud: actual.longitud === null ? null : Number(actual.longitud),
      };

      // Se valida el conjunto resultante: la condición frente al IVA y el CUIT tienen que ser coherentes.
      const condicion = (cambios.condicionIva ?? actual.condicion_iva) as CondicionIva;
      const cuit = cambios.cuit !== undefined ? cambios.cuit : actual.cuit;
      this.validarCuitSegunCondicion(condicion, cuit ?? null);
      if (cambios.preventistaId) await this.validarPreventista(c, actor.distribuidoraId, cambios.preventistaId);

      const asignaciones: string[] = [];
      const valores: unknown[] = [id, actor.distribuidoraId];
      const diferencias: Record<string, { antes: unknown; despues: unknown }> = {};
      for (const campo of Object.keys(cambios) as (keyof DatosEditarComercio)[]) {
        if (cambios[campo] === undefined) continue;
        const nuevo = cambios[campo] ?? null;
        const antes = actualPorCampo[campo];
        const igual = campo === 'limiteCredito' ? (antes === null || nuevo === null ? antes === nuevo : Number(antes) === Number(nuevo)) : antes === nuevo;
        if (igual) continue;
        valores.push(nuevo);
        asignaciones.push(`${COLUMNAS_EDITABLES[campo]} = $${valores.length}`);
        diferencias[campo] = { antes, despues: nuevo };
      }

      // Dar de baja un comercio: no puede tener pedidos en curso, y se cierran las cuentas de sus usuarios.
      if (diferencias.activo && diferencias.activo.despues === false) {
        const { rows } = await c.query(`SELECT COUNT(*) AS n FROM pedidos WHERE comercio_id = $1 AND estado IN ${ESTADOS_ABIERTOS}`, [id]);
        const abiertos = Number(rows[0].n);
        if (abiertos > 0) {
          throw new ErrorApp(409, 'COMERCIO_CON_PEDIDOS_ABIERTOS', `El comercio tiene ${abiertos} ${abiertos === 1 ? 'pedido' : 'pedidos'} en curso. Entregalos o cancelalos antes de darlo de baja.`);
        }
        await c.query('UPDATE usuarios SET activo = FALSE WHERE comercio_id = $1', [id]);
        await c.query('UPDATE refresh_tokens SET revocado_en = NOW() WHERE revocado_en IS NULL AND usuario_id IN (SELECT id FROM usuarios WHERE comercio_id = $1)', [id]);
      }

      // Lo que fija una persona en el mapa queda como ubicación manual (y no se pisa al cambiar la dirección).
      if (diferencias.latitud || diferencias.longitud) asignaciones.push(`ubicacion_origen = ${cambios.latitud === null ? 'NULL' : "'manual'"}`);

      if (asignaciones.length > 0) {
        try {
          await c.query(`UPDATE comercios SET ${asignaciones.join(', ')} WHERE id = $1 AND distribuidora_id = $2`, valores);
        } catch (error) {
          this.traducir(error);
        }
      }
      return { diferencias, ubicacionManual: actual.ubicacion_origen === 'manual' || cambios.latitud != null, nombre: cambios.nombre ?? actual.nombre };
    });

    const { diferencias, ubicacionManual, nombre } = resultado;
    const nuevoPreventista = diferencias.preventistaId?.despues;
    if (typeof nuevoPreventista === 'number') await this.avisarAsignacion(actor, nuevoPreventista, [nombre]);
    if (diferencias.direccion && !ubicacionManual) {
      const nueva = diferencias.direccion.despues as string | null;
      if (nueva) await this.ubicarSiPuede(actor.distribuidoraId, id, nueva, true);
      else await this.pool.query('UPDATE comercios SET latitud = NULL, longitud = NULL, ubicacion_origen = NULL WHERE id = $1 AND distribuidora_id = $2', [id, actor.distribuidoraId]);
    }
    if (Object.keys(diferencias).length > 0) {
      const accion = diferencias.limiteCredito ? 'comercio.cambio_limite' : diferencias.preventistaId ? 'comercio.cambio_preventista' : diferencias.activo ? (diferencias.activo.despues ? 'comercio.activar' : 'comercio.desactivar') : 'comercio.editar';
      await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion, entidad: 'comercio', entidadId: id, datos: { cambios: diferencias }, ip });
    }
    return this.obtener(actor, id);
  }

  /** Busca la dirección en Google y guarda el punto; si no hay clave o no la encuentra, no hace nada (ni falla). */
  private async ubicarSiPuede(distribuidoraId: number, id: number, direccion: string, limpiarSiNoEncuentra = false): Promise<void> {
    let punto = null;
    if (this.geocodificador.disponible) {
      try {
        punto = await this.geocodificador.buscar(direccion);
      } catch {
        return; // un fallo de Google no impide guardar el comercio
      }
    }
    if (punto) {
      await this.pool.query("UPDATE comercios SET latitud = $3, longitud = $4, ubicacion_origen = 'automatica' WHERE id = $1 AND distribuidora_id = $2 AND ubicacion_origen IS DISTINCT FROM 'manual'", [id, distribuidoraId, punto.latitud, punto.longitud]);
    } else if (limpiarSiNoEncuentra) {
      await this.pool.query("UPDATE comercios SET latitud = NULL, longitud = NULL, ubicacion_origen = NULL WHERE id = $1 AND distribuidora_id = $2 AND ubicacion_origen IS DISTINCT FROM 'manual'", [id, distribuidoraId]);
    }
  }

  /** Vuelve a buscar la ubicación del comercio por su dirección (la persona lo pide a propósito: pisa también una ubicación manual). */
  async ubicar(actor: UsuarioAutenticado, id: number, ip: string | null): Promise<ComercioDetalle> {
    const fila = await this.buscar(this.pool, actor.distribuidoraId, id);
    if (!fila.direccion) throw new ErrorApp(422, 'SIN_DIRECCION', 'El comercio no tiene dirección cargada. Cargala o ubicalo a mano en el mapa.');
    if (!this.geocodificador.disponible) throw new ErrorApp(503, 'MAPAS_NO_CONFIGURADO', 'Falta configurar la clave de Google Maps en el servidor.');
    let punto;
    try {
      punto = await this.geocodificador.buscar(fila.direccion);
    } catch {
      throw new ErrorApp(502, 'MAPAS_NO_DISPONIBLE', 'Google Maps no respondió. Probá de nuevo en un rato.');
    }
    if (!punto) throw new ErrorApp(422, 'DIRECCION_NO_ENCONTRADA', 'No encontramos esa dirección en el mapa. Revisala o ubicá el comercio a mano.');
    await this.pool.query("UPDATE comercios SET latitud = $3, longitud = $4, ubicacion_origen = 'automatica' WHERE id = $1 AND distribuidora_id = $2", [id, actor.distribuidoraId, punto.latitud, punto.longitud]);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'comercio.ubicar', entidad: 'comercio', entidadId: id, datos: { latitud: punto.latitud, longitud: punto.longitud }, ip });
    return this.obtener(actor, id);
  }

  /** Busca la ubicación de los comercios activos que todavía no la tienen (hasta 100 por vez). */
  async ubicarPendientes(actor: UsuarioAutenticado, ip: string | null): Promise<{ ubicados: number; noEncontrados: number; sinDireccion: number; restantes: number }> {
    if (!this.geocodificador.disponible) throw new ErrorApp(503, 'MAPAS_NO_CONFIGURADO', 'Falta configurar la clave de Google Maps en el servidor.');
    const { rows } = await this.pool.query<{ id: number; direccion: string | null }>('SELECT id, direccion FROM comercios WHERE distribuidora_id = $1 AND activo AND latitud IS NULL ORDER BY id', [actor.distribuidoraId]);
    const sinDireccion = rows.filter((r) => !r.direccion).length;
    const aBuscar = rows.filter((r) => r.direccion).slice(0, 100);
    let ubicados = 0;
    let noEncontrados = 0;
    for (const r of aBuscar) {
      let punto = null;
      try {
        punto = await this.geocodificador.buscar(r.direccion!);
      } catch {
        throw new ErrorApp(502, 'MAPAS_NO_DISPONIBLE', 'Google Maps dejó de responder. Probá de nuevo en un rato.');
      }
      if (punto) {
        await this.pool.query("UPDATE comercios SET latitud = $3, longitud = $4, ubicacion_origen = 'automatica' WHERE id = $1 AND distribuidora_id = $2 AND latitud IS NULL", [r.id, actor.distribuidoraId, punto.latitud, punto.longitud]);
        ubicados++;
      } else noEncontrados++;
    }
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'comercio.ubicar_pendientes', entidad: 'comercio', datos: { ubicados, noEncontrados, sinDireccion }, ip });
    return { ubicados, noEncontrados, sinDireccion, restantes: rows.length - sinDireccion - aBuscar.length };
  }

  /** Comercios activos con su lugar en el mapa, para ver todos los negocios (y colorearlos por zona o deuda). */
  async mapa(actor: UsuarioAutenticado): Promise<MapaDeComercios> {
    const verCuenta = puedeVerCuenta(actor.rol);
    const cartera = carteraDe(actor);
    const { rows } = await this.pool.query<Fila>(
      `${SELECT} WHERE c.distribuidora_id = $1 AND c.activo ${cartera !== null ? 'AND c.preventista_id = $2' : ''} ORDER BY c.nombre, c.id`,
      cartera !== null ? [actor.distribuidoraId, cartera] : [actor.distribuidoraId],
    );
    const comercios: ComercioEnMapa[] = [];
    let sinUbicacion = 0;
    const sinUbicar: MapaDeComercios['sinUbicar'] = [];
    for (const f of rows) {
      const ubicacion = aUbicacion(f);
      if (!ubicacion) {
        sinUbicacion++;
        if (sinUbicar.length < 100) sinUbicar.push({ id: f.id, nombre: f.nombre, conDireccion: Boolean(f.direccion) });
        continue;
      }
      comercios.push({
        id: f.id,
        nombre: f.nombre,
        direccion: f.direccion,
        telefono: f.telefono,
        zona: f.zona_id ? { id: f.zona_id, nombre: f.zona_nombre ?? '' } : null,
        ubicacion,
        ...(verCuenta ? { deudaVencida: Number(f.vencido ?? 0) > 0 } : {}),
      });
    }
    const { rows: d } = await this.pool.query<{ latitud: string | null; longitud: string | null; domicilio: string | null; domicilio_deposito: string | null }>('SELECT latitud, longitud, domicilio, domicilio_deposito FROM distribuidoras WHERE id = $1', [actor.distribuidoraId]);
    const salida = d[0]?.latitud != null && d[0]?.longitud != null ? { latitud: Number(d[0].latitud), longitud: Number(d[0].longitud) } : null;
    return { salida, domicilio: d[0]?.domicilio ?? null, domicilioDeposito: d[0]?.domicilio_deposito ?? null, comercios, sinUbicacion, sinUbicar };
  }

  /** Preventistas activos de la distribuidora, para asignarles comercios. */
  async preventistas(actor: UsuarioAutenticado): Promise<{ id: number; nombre: string; comercios: number }[]> {
    const { rows } = await this.pool.query(
      `SELECT u.id, u.nombre, (SELECT COUNT(*) FROM comercios c WHERE c.preventista_id = u.id AND c.activo) AS comercios
       FROM usuarios u WHERE u.distribuidora_id = $1 AND u.rol = 'preventista' AND u.activo ORDER BY u.nombre, u.id`,
      [actor.distribuidoraId],
    );
    return rows.map((f) => ({ id: f.id, nombre: f.nombre, comercios: Number(f.comercios) }));
  }

  /** El preventista asignado tiene que ser un usuario activo con ese rol y de la misma distribuidora. */
  private async validarPreventista(db: Pool | Cliente, distribuidoraId: number, usuarioId: number): Promise<void> {
    const { rows } = await db.query("SELECT 1 FROM usuarios WHERE id = $1 AND distribuidora_id = $2 AND rol = 'preventista' AND activo", [usuarioId, distribuidoraId]);
    if (!rows[0]) throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'preventistaId', mensaje: 'El preventista elegido no existe o está desactivado' }]);
  }

  /** Salvo para consumidores finales, hace falta el CUIT (lo necesita la factura). */
  private validarCuitSegunCondicion(condicion: CondicionIva, cuit: string | null): void {
    if (condicion !== 'consumidor_final' && !cuit) {
      throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'cuit', mensaje: 'El CUIT es obligatorio para esta condición frente al IVA' }]);
    }
  }

  private traducir(error: unknown): never {
    const codigo = codigoPg(error);
    if (codigo === '23505') throw conflicto('Ya existe un comercio con ese CUIT', 'CUIT_EN_USO');
    if (codigo === '23503') throw datosInvalidos('Los datos enviados no son válidos', [{ campo: 'zonaId', mensaje: 'La zona indicada no existe' }]);
    if (codigo === '23514' && restoDe(error as { constraint?: string }).includes('limite_credito')) throw datosInvalidos('El límite de crédito no es válido');
    throw error;
  }

  private async buscar(db: Pool | Cliente, distribuidoraId: number, id: number, bloquear = false): Promise<Fila> {
    const { rows } = await db.query<Fila>(`${SELECT} WHERE c.id = $1 AND c.distribuidora_id = $2 ${bloquear ? 'FOR UPDATE OF c' : ''}`, [id, distribuidoraId]);
    // Un comercio de otra distribuidora se trata como inexistente.
    if (!rows[0]) throw noEncontrado('El comercio');
    return rows[0];
  }
}
