import { proximaFechaDeEntrega } from '../../dominio/entregas.js';
import { diferenciaDias, hoyArgentina, limitesDelMes, sumarDias } from '../../dominio/fechas.js';
import { centavosAPesos, pesosACentavos } from '../../dominio/iva.js';
import type { Pool } from '../../db/pool.js';
import { prohibido } from '../../errores.js';
import { carteraDe } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { VENTAS } from '../reportes/reportes.servicio.js';

/** Días sin pedir a partir de los cuales conviene ir a buscar a un comercio. */
export const DIAS_SIN_PEDIR = 21;

/** Un comercio de la cartera, como se lo ve en la ruta de visitas. */
export interface ComercioParaVisitar {
  id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  zona: string | null;
  /** Próximo día de reparto de su zona (null si no tiene zona o días). */
  proximaEntrega: string | null;
  ultimoPedido: string | null;
  /** Días desde su último pedido (null si nunca pidió). */
  diasSinPedir: number | null;
  /** Ya tiene un pedido en curso: no hace falta tomarle otro. */
  pedidoEnCurso: boolean;
  /** El más reciente de sus pedidos en curso (para abrirlo desde la ruta). */
  pedidoEnCursoId: number | null;
  deudaVencida: string;
}

export interface ResumenDelPreventista {
  mes: { desde: string; hasta: string };
  /** Lo entregado en el mes a los comercios de su cartera (una venta = un pedido entregado, como en los reportes). */
  ventasMes: string;
  /** El mismo tramo del mes anterior, para comparar períodos iguales. */
  ventasMesAnterior: string;
  pedidosEntregados: number;
  /** De esos pedidos, cuántos cargó él en la visita (el resto los hizo el comercio desde la app). */
  cargadosPorMi: number;
  /** null = la distribuidora no le cargó un porcentaje. */
  comisionPorcentaje: number | null;
  comisionEstimada: string | null;
  diasSinPedir: number;
  visitas: ComercioParaVisitar[];
}

const ESTADOS_EN_CURSO = "('pendiente', 'revisar', 'confirmado', 'preparado')";

/**
 * Lo que necesita el preventista para su día: cómo le va en el mes (ventas de su cartera y comisión estimada) y la
 * ruta de visitas (sus comercios ordenados por el próximo día de reparto, para tomarles el pedido antes).
 */
export class ServicioPreventistas {
  constructor(private readonly pool: Pool) {}

  async miResumen(actor: UsuarioAutenticado): Promise<ResumenDelPreventista> {
    const cartera = carteraDe(actor);
    if (cartera === null) throw prohibido('Solo un preventista tiene cartera');
    const hoy = hoyArgentina(new Date());
    const mes = limitesDelMes(hoy);
    const anterior = limitesDelMes(hoy, -1);
    const anteriorHasta = sumarDias(anterior.desde, Math.min(Number(hoy.slice(8, 10)), diferenciaDias(anterior.desde, mes.desde)));

    // Las ventas se acreditan al preventista que tenía el comercio cuando se hizo el pedido (pedidos.preventista_id).
    const { rows: totales } = await this.pool.query(
      `WITH v AS (${VENTAS})
       SELECT COALESCE(SUM(v.importe) FILTER (WHERE v.fecha >= $3::date AND v.fecha < $4::date), 0) AS mes,
              COUNT(*) FILTER (WHERE v.fecha >= $3::date AND v.fecha < $4::date) AS pedidos,
              COUNT(*) FILTER (WHERE v.fecha >= $3::date AND v.fecha < $4::date AND p.usuario_id = $2) AS cargados,
              COALESCE(SUM(v.importe) FILTER (WHERE v.fecha >= $5::date AND v.fecha < $6::date), 0) AS anterior
       FROM v JOIN pedidos p ON p.id = v.pedido_id
       WHERE p.preventista_id = $2`,
      [actor.distribuidoraId, cartera, mes.desde, mes.hasta, anterior.desde, anteriorHasta],
    );
    const { rows: yo } = await this.pool.query<{ comision_porcentaje: string | null }>('SELECT comision_porcentaje FROM usuarios WHERE id = $1', [cartera]);
    const porcentaje = yo[0]?.comision_porcentaje == null ? null : Number(yo[0].comision_porcentaje);
    const ventasCent = pesosACentavos(totales[0].mes);

    const { rows: comercios } = await this.pool.query(
      `SELECT c.id, c.nombre, c.direccion, c.telefono, z.nombre AS zona, z.dias_entrega, COALESCE(s.vencido, 0) AS vencido,
              (SELECT MAX(p.creado_en) FROM pedidos p WHERE p.comercio_id = c.id AND p.estado <> 'cancelado') AS ultimo,
              (SELECT p.id FROM pedidos p WHERE p.comercio_id = c.id AND p.estado IN ${ESTADOS_EN_CURSO} ORDER BY p.creado_en DESC, p.id DESC LIMIT 1) AS en_curso_id
       FROM comercios c LEFT JOIN zonas z ON z.id = c.zona_id LEFT JOIN saldos_comercio s ON s.comercio_id = c.id
       WHERE c.distribuidora_id = $1 AND c.preventista_id = $2 AND c.activo`,
      [actor.distribuidoraId, cartera],
    );
    const visitas: ComercioParaVisitar[] = comercios.map((c) => {
      const ultimo = c.ultimo ? hoyArgentina(c.ultimo) : null;
      return {
        id: c.id,
        nombre: c.nombre,
        direccion: c.direccion,
        telefono: c.telefono,
        zona: c.zona,
        proximaEntrega: c.dias_entrega ? proximaFechaDeEntrega((c.dias_entrega as number[]).map(Number), hoy) : null,
        ultimoPedido: ultimo,
        diasSinPedir: ultimo ? diferenciaDias(ultimo, hoy) : null,
        pedidoEnCurso: c.en_curso_id !== null,
        pedidoEnCursoId: c.en_curso_id,
        deudaVencida: centavosAPesos(pesosACentavos(c.vencido)),
      };
    });
    // Ruta de visitas: primero los que reciben antes (agrupados por zona); dentro de cada zona, los que hace más que no piden.
    visitas.sort((a, b) => (a.proximaEntrega ?? '9999').localeCompare(b.proximaEntrega ?? '9999') || (a.zona ?? '').localeCompare(b.zona ?? '') || (b.diasSinPedir ?? 9999) - (a.diasSinPedir ?? 9999) || a.nombre.localeCompare(b.nombre));

    return {
      mes,
      ventasMes: centavosAPesos(ventasCent),
      ventasMesAnterior: centavosAPesos(pesosACentavos(totales[0].anterior)),
      pedidosEntregados: Number(totales[0].pedidos),
      cargadosPorMi: Number(totales[0].cargados),
      comisionPorcentaje: porcentaje,
      comisionEstimada: porcentaje === null ? null : centavosAPesos(Math.round((ventasCent * porcentaje) / 100)),
      diasSinPedir: DIAS_SIN_PEDIR,
      visitas,
    };
  }
}
