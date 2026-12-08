import { z } from 'zod';
import type { Pool } from '../../db/pool.js';
import { esquemaFecha } from '../../utilidades/esquemas.js';
import { tienePermiso, type Permiso } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { HerramientaIA } from '../../servicios/anthropic.js';
import type { ServicioCobranzas } from '../cobranzas/cobranzas.servicio.js';
import type { ServicioGestionPedidos } from '../pedidos/gestion.servicio.js';
import type { ServicioReportes, Tabla } from '../reportes/reportes.servicio.js';
import type { ServicioStock } from '../stock/stock.servicio.js';

/** Hasta cuántas filas de un resultado se le pasan al modelo (el resto se resume): controla el costo y el ruido. */
const MAX_FILAS = 30;

/**
 * Una consulta de SOLO LECTURA que el asistente puede hacer. El modelo no escribe consultas a la base: elige entre estas
 * herramientas, que usan los mismos servicios (y los mismos filtros por distribuidora y permisos) que el resto de la aplicación.
 */
export interface HerramientaDelAsistente {
  definicion: HerramientaIA;
  /** Cómo se muestra en la pantalla («Consulté: Ventas por período»). */
  titulo: string;
  /** Sin este permiso la herramienta no se le ofrece al modelo. */
  permiso: Permiso;
  ejecutar(actor: UsuarioAutenticado, entrada: unknown): Promise<unknown>;
}

interface Servicios {
  pool: Pool;
  reportes: ServicioReportes;
  cobranzas: ServicioCobranzas;
  stock: ServicioStock;
  gestion: ServicioGestionPedidos;
}

const periodo = z.object({ desde: esquemaFecha.optional(), hasta: esquemaFecha.optional() });
const propiedadesPeriodo = {
  desde: { type: 'string', description: 'Primer día del período, aaaa-mm-dd. Si no se indica, es el primer día del mes actual.' },
  hasta: { type: 'string', description: 'Último día del período, aaaa-mm-dd. Si no se indica, es hoy.' },
};

/** Una tabla de reporte, en forma compacta para el modelo: columnas, filas (en el mismo orden) y totales. */
function compactar(tabla: Tabla): unknown {
  return {
    titulo: tabla.titulo,
    desde: tabla.desde,
    hasta: tabla.hasta,
    columnas: tabla.columnas.map((c) => c.titulo),
    filas: tabla.filas.slice(0, MAX_FILAS).map((f) => tabla.columnas.map((c) => f[c.clave] ?? null)),
    filasOmitidas: Math.max(0, tabla.filas.length - MAX_FILAS),
    totales: tabla.totales,
  };
}

export function crearHerramientas({ pool, reportes, cobranzas, stock, gestion }: Servicios): HerramientaDelAsistente[] {
  const reporte = (nombre: 'ventas' | 'productos' | 'comercios' | 'zonas' | 'perdidas' | 'faltantes') => async (actor: UsuarioAutenticado, entrada: unknown) => {
    const { desde, hasta, agrupar, limite } = z.object({ ...periodo.shape, agrupar: z.enum(['dia', 'semana', 'mes']).default('dia'), limite: z.coerce.number().int().min(1).max(MAX_FILAS).default(10) }).parse(entrada ?? {});
    return compactar(await reportes.generar(actor, nombre, { ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}), agrupar, limite, formato: 'json' }));
  };
  const conLimite = { limite: { type: 'integer', description: 'Cuántas filas traer (hasta 30).' } };

  const herramientas: HerramientaDelAsistente[] = [
    {
      titulo: 'Resumen del mes',
      permiso: 'reportes:ver',
      definicion: {
        name: 'resumen_del_mes',
        description: 'Ventas del mes en curso contra el mismo período del mes anterior (con la variación en %), cantidad de pedidos, ticket promedio, ventas por zona, productos más vendidos y pedidos por confirmar.',
        input_schema: { type: 'object', properties: {} },
      },
      ejecutar: async (actor) => reportes.resumen(actor),
    },
    {
      titulo: 'Ventas por período',
      permiso: 'reportes:ver',
      definicion: {
        name: 'ventas',
        description: 'Ventas (pedidos entregados) agrupadas por día, semana o mes en un rango de fechas, con cantidad de pedidos, total y ticket promedio, más los totales del período. Sirve para comparar períodos: se la llama una vez por período.',
        input_schema: { type: 'object', properties: { ...propiedadesPeriodo, agrupar: { type: 'string', enum: ['dia', 'semana', 'mes'] } } },
      },
      ejecutar: reporte('ventas'),
    },
    {
      titulo: 'Productos más vendidos',
      permiso: 'reportes:ver',
      definicion: { name: 'productos_mas_vendidos', description: 'Ranking de productos por importe vendido en un período (unidades, pedidos, importe y % del total).', input_schema: { type: 'object', properties: { ...propiedadesPeriodo, ...conLimite } } },
      ejecutar: reporte('productos'),
    },
    {
      titulo: 'Comercios que más compran',
      permiso: 'reportes:ver',
      definicion: { name: 'comercios_que_mas_compran', description: 'Ranking de comercios por importe comprado en un período (zona, pedidos y total).', input_schema: { type: 'object', properties: { ...propiedadesPeriodo, ...conLimite } } },
      ejecutar: reporte('comercios'),
    },
    {
      titulo: 'Ventas por zona',
      permiso: 'reportes:ver',
      definicion: { name: 'ventas_por_zona', description: 'Ventas por zona de reparto en un período (comercios, pedidos, total y porcentaje).', input_schema: { type: 'object', properties: { ...propiedadesPeriodo, ...conLimite } } },
      ejecutar: reporte('zonas'),
    },
    {
      titulo: 'Ventas perdidas',
      permiso: 'reportes:ver',
      definicion: { name: 'ventas_perdidas', description: 'Pedidos que no se concretaron (cancelados o con faltantes) en un período y el importe que se perdió, con sus motivos.', input_schema: { type: 'object', properties: { ...propiedadesPeriodo, ...conLimite } } },
      ejecutar: reporte('perdidas'),
    },
    {
      titulo: 'Faltantes de stock',
      permiso: 'reportes:ver',
      definicion: { name: 'faltantes_de_stock', description: 'Productos que faltaron al confirmar o preparar pedidos en un período (cuántas veces y cuántas unidades).', input_schema: { type: 'object', properties: { ...propiedadesPeriodo, ...conLimite } } },
      ejecutar: reporte('faltantes'),
    },
    {
      titulo: 'Deudores',
      permiso: 'cuenta:ver_todas',
      definicion: {
        name: 'deudores',
        description: 'Comercios según su situación de cuenta corriente: con deuda, con deuda vencida (los más atrasados primero), con saldo a favor o al día. Trae saldo, deuda vencida, días de atraso y último pago de cada uno.',
        input_schema: { type: 'object', properties: { estado: { type: 'string', enum: ['deuda', 'vencidos', 'a_favor', 'al_dia'], description: 'Por defecto: vencidos.' }, ...conLimite } },
      },
      ejecutar: async (actor, entrada) => {
        const { estado, limite } = z.object({ estado: z.enum(['deuda', 'vencidos', 'a_favor', 'al_dia']).default('vencidos'), limite: z.coerce.number().int().min(1).max(MAX_FILAS).default(10) }).parse(entrada ?? {});
        const pagina = await cobranzas.deudores(actor, { estado, pagina: 1, limite });
        return {
          totalDeComercios: pagina.total,
          comercios: pagina.datos.map((d) => ({ comercioId: d.id, nombre: d.nombre, zona: d.zona, saldo: d.saldo, vencido: d.vencido, diasDeAtraso: d.diasAtraso, ultimoPago: d.ultimoPago ? String(d.ultimoPago).slice(0, 10) : null })),
        };
      },
    },
    {
      titulo: 'Resumen de cobranzas',
      permiso: 'cuenta:ver_todas',
      definicion: { name: 'resumen_de_cobranzas', description: 'Cobrado en el mes y en el mes anterior, deuda en plazo, deuda vencida, saldo a favor y cuántos comercios hay en cada situación.', input_schema: { type: 'object', properties: {} } },
      ejecutar: async (actor) => cobranzas.resumen(actor),
    },
    {
      titulo: 'Stock bajo',
      permiso: 'stock:gestionar',
      definicion: { name: 'stock_bajo', description: 'Productos con stock igual o menor a su mínimo, los más urgentes primero (stock, reservado, mínimo y faltante, en la unidad de venta de cada producto), con lo que vende por día, cuántos días le alcanza y cuánto conviene pedir para cubrir 14 días de venta.', input_schema: { type: 'object', properties: {} } },
      ejecutar: async (actor) => {
        const { datos, total } = await stock.alertas(actor);
        return { total, productos: datos.slice(0, MAX_FILAS).map((a) => ({ nombre: a.nombre, stock: a.stock, reservado: a.stockReservado, minimo: a.stockMinimo, faltante: a.faltante, sinStock: a.sinStock, unidad: a.unidadVenta, ventaPorDia: a.ventaDiaria, diasQueAlcanza: a.diasDeStock, conviene_pedir: a.sugerido })) };
      },
    },
    {
      titulo: 'Pedidos en curso',
      permiso: 'pedidos:ver_todos',
      definicion: { name: 'pedidos_en_curso', description: 'Cuántos pedidos hay hoy en cada estado en curso: pendientes de confirmar, a revisar, confirmados y preparados.', input_schema: { type: 'object', properties: {} } },
      ejecutar: async (actor) => gestion.contadores(actor),
    },
    {
      titulo: 'Comercios que dejaron de pedir',
      permiso: 'comercios:ver',
      definicion: {
        name: 'comercios_que_dejaron_de_pedir',
        description: 'Comercios activos que solían pedir con cierta frecuencia (al menos 3 pedidos en los últimos 180 días) y hace bastante más de lo habitual que no piden. Trae el último pedido, los días sin pedir, cada cuántos días pedían, el teléfono y el saldo. Los más atrasados primero.',
        input_schema: { type: 'object', properties: { ...conLimite } },
      },
      ejecutar: async (actor, entrada) => {
        const { limite } = z.object({ limite: z.coerce.number().int().min(1).max(MAX_FILAS).default(10) }).parse(entrada ?? {});
        const { rows } = await pool.query(
          `WITH pedidos_comercio AS (
             SELECT p.comercio_id, COUNT(*) AS n, MAX(p.creado_en)::date AS ultimo, MIN(p.creado_en)::date AS primero
             FROM pedidos p WHERE p.distribuidora_id = $1 AND p.estado <> 'cancelado' AND p.creado_en >= NOW() - INTERVAL '180 days'
             GROUP BY p.comercio_id HAVING COUNT(*) >= 3
           )
           SELECT c.id, c.nombre, c.telefono, z.nombre AS zona, pc.ultimo::text AS ultimo_pedido,
                  (CURRENT_DATE - pc.ultimo) AS dias_sin_pedir,
                  GREATEST(1, ROUND((pc.ultimo - pc.primero)::numeric / (pc.n - 1))) AS cada_dias,
                  COALESCE(s.saldo, 0) AS saldo
           FROM pedidos_comercio pc
           JOIN comercios c ON c.id = pc.comercio_id AND c.activo
           LEFT JOIN zonas z ON z.id = c.zona_id
           LEFT JOIN saldos_comercio s ON s.comercio_id = c.id
           WHERE (CURRENT_DATE - pc.ultimo) >= 7
             AND (CURRENT_DATE - pc.ultimo) >= 1.5 * GREATEST(1, ROUND((pc.ultimo - pc.primero)::numeric / (pc.n - 1)))
           ORDER BY (CURRENT_DATE - pc.ultimo)::numeric / GREATEST(1, ROUND((pc.ultimo - pc.primero)::numeric / (pc.n - 1))) DESC, c.nombre
           LIMIT $2`,
          [actor.distribuidoraId, limite],
        );
        return {
          comercios: rows.map((r) => ({ comercioId: r.id, nombre: r.nombre, zona: r.zona, telefono: r.telefono, ultimoPedido: r.ultimo_pedido, diasSinPedir: Number(r.dias_sin_pedir), pedianCadaDias: Number(r.cada_dias), saldo: String(r.saldo) })),
        };
      },
    },
  ];
  return herramientas;
}

/** Las herramientas que esta persona puede usar según su rol. */
export const herramientasPermitidas = (actor: UsuarioAutenticado, todas: HerramientaDelAsistente[]): HerramientaDelAsistente[] => todas.filter((h) => tienePermiso(actor.rol, h.permiso));
