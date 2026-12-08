import type { Pool } from '../../db/pool.js';
import { ErrorApp, conflicto, datosInvalidos, prohibido } from '../../errores.js';
import { logger } from '../../config/logger.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { ErrorInterprete, type InterpretePedidos, type ProductoParaInterpretar } from '../../servicios/interprete-de-pedidos.js';
import type { ProductoCatalogo, ServicioProductos } from '../productos/productos.servicio.js';

const MAX_TEXTO = 800;
const MAX_CANTIDAD = 9999;
/** Cuántas veces por hora puede pedir que le armen un pedido (cada consulta tiene un costo). */
const MAX_POR_HORA = 20;

export interface LineaDeTexto {
  producto: ProductoCatalogo;
  cantidad: number;
  /** Lo que escribió la persona. */
  texto: string;
}
export interface DudaDeTexto {
  texto: string;
  cantidad: number;
  opciones: ProductoCatalogo[];
}
export interface PedidoDeTexto {
  lineas: LineaDeTexto[];
  dudas: DudaDeTexto[];
  noEncontrado: string[];
}

const NOMBRE_UNIDAD: Record<string, string> = { unidad: 'Unidad', caja: 'Caja', bulto: 'Bulto', pack: 'Pack', display: 'Display' };
const cantidadValida = (n: number): number => Math.min(MAX_CANTIDAD, Math.max(1, Math.round(n)));

/**
 * Pedido por texto: el comercio escribe (o dicta) lo que necesita y un modelo de lenguaje lo traduce a productos del catálogo. El
 * modelo solo PROPONE: acá se descarta todo lo que no sea un producto activo del catálogo y el comercio siempre revisa y confirma
 * antes de que algo entre al pedido.
 */
export class ServicioPedidoPorTexto {
  private readonly consultas = new Map<number, number[]>();

  constructor(
    private readonly pool: Pool,
    private readonly productos: ServicioProductos,
    private readonly interprete: InterpretePedidos,
  ) {}

  get disponible(): boolean {
    return this.interprete.disponible;
  }

  private limitar(usuarioId: number): void {
    const ahora = Date.now();
    const recientes = (this.consultas.get(usuarioId) ?? []).filter((t) => ahora - t < 3_600_000);
    if (recientes.length >= MAX_POR_HORA) throw new ErrorApp(429, 'DEMASIADAS_CONSULTAS', 'Hiciste muchas consultas seguidas. Probá de nuevo en un rato o armá el pedido desde el catálogo.');
    recientes.push(ahora);
    this.consultas.set(usuarioId, recientes);
  }

  async interpretar(actor: UsuarioAutenticado, textoCrudo: string): Promise<PedidoDeTexto> {
    // El comercio arma el suyo; el preventista (o el vendedor) lo usa al tomarle el pedido a un comercio. La ruta ya exige
    // permiso para crear pedidos, y acá solo se interpreta el texto contra el catálogo: no se guarda nada.
    if (actor.rol === 'comercio' && !actor.comercioId) throw prohibido();
    if (!this.interprete.disponible) throw conflicto('El pedido por texto todavía no está activado.', 'PEDIDO_POR_TEXTO_NO_DISPONIBLE');
    const texto = textoCrudo.trim();
    if (texto.length < 2) throw datosInvalidos('Escribí lo que necesitás', [{ campo: 'texto', mensaje: 'Escribí lo que necesitás' }]);
    if (texto.length > MAX_TEXTO) throw datosInvalidos(`El pedido es demasiado largo (hasta ${MAX_TEXTO} letras)`, [{ campo: 'texto', mensaje: `Hasta ${MAX_TEXTO} letras` }]);
    this.limitar(actor.id);

    const { rows } = await this.pool.query<{ id: number; nombre: string; codigo: string | null; unidad_venta: string; unidades_por_bulto: number }>(
      'SELECT id, nombre, codigo, unidad_venta, unidades_por_bulto FROM productos WHERE distribuidora_id = $1 AND activo ORDER BY nombre, id LIMIT 800',
      [actor.distribuidoraId],
    );
    const catalogo: ProductoParaInterpretar[] = rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      codigo: r.codigo,
      presentacion: r.unidades_por_bulto > 1 ? `${NOMBRE_UNIDAD[r.unidad_venta] ?? r.unidad_venta} x ${r.unidades_por_bulto}` : (NOMBRE_UNIDAD[r.unidad_venta] ?? r.unidad_venta),
    }));
    const validos = new Set(catalogo.map((p) => p.id));

    let interpretado;
    try {
      interpretado = await this.interprete.interpretar(texto, catalogo);
    } catch (error) {
      if (error instanceof ErrorInterprete) {
        logger.warn({ err: error, codigo: error.codigo }, 'No se pudo interpretar el pedido escrito');
        throw new ErrorApp(502, 'ASISTENTE_NO_DISPONIBLE', error.codigo === 'SIN_CONEXION' ? error.message : 'El asistente no pudo armar el pedido ahora. Probá de nuevo en un rato o usá el catálogo.');
      }
      throw error;
    }

    // Se descarta todo lo que el modelo haya inventado o que no se pueda pedir, y se juntan los repetidos.
    const sumadas = new Map<number, { cantidad: number; texto: string }>();
    for (const l of interpretado.lineas) {
      if (!validos.has(l.productoId)) continue;
      const previa = sumadas.get(l.productoId);
      sumadas.set(l.productoId, { cantidad: cantidadValida((previa?.cantidad ?? 0) + l.cantidad), texto: previa ? `${previa.texto} + ${l.texto}` : l.texto });
    }
    const noEncontrado = interpretado.noEncontrado.map((t) => t.trim().slice(0, 120)).filter(Boolean).slice(0, 10);
    const dudas: { texto: string; cantidad: number; opciones: number[] }[] = [];
    for (const d of interpretado.dudas) {
      const opciones = [...new Set(d.opciones.filter((id) => validos.has(id)))].slice(0, 4);
      const texto = d.texto.trim().slice(0, 120);
      if (opciones.length >= 2) dudas.push({ texto, cantidad: cantidadValida(d.cantidad), opciones });
      else if (opciones.length === 1 && !sumadas.has(opciones[0]!)) sumadas.set(opciones[0]!, { cantidad: cantidadValida(d.cantidad), texto });
      else if (opciones.length === 0 && texto) noEncontrado.push(texto);
    }

    const ids = [...new Set([...sumadas.keys(), ...dudas.flatMap((d) => d.opciones)])];
    const porId = new Map((await this.productos.catalogoPorIds(actor, ids)).map((p) => [p.id, p]));
    return {
      lineas: [...sumadas].flatMap(([id, v]) => (porId.has(id) ? [{ producto: porId.get(id)!, cantidad: v.cantidad, texto: v.texto }] : [])),
      dudas: dudas.map((d) => ({ texto: d.texto, cantidad: d.cantidad, opciones: d.opciones.flatMap((id) => porId.get(id) ?? []) })).filter((d) => d.opciones.length >= 2),
      noEncontrado,
    };
  }
}
