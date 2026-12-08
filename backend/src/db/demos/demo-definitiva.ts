import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg, { type Pool } from 'pg';
import { armarCuit } from '../../dominio/cuit.js';
import { LOCALES_DE_LA_DEMO, type LocalDeLaDemo, type TipoDeLocal } from './demo-comercios.js';
import { ServicioCobranzas } from '../../modulos/cobranzas/cobranzas.servicio.js';
import { ServicioGestionPedidos } from '../../modulos/pedidos/gestion.servicio.js';
import { ServicioPedidos } from '../../modulos/pedidos/pedidos.servicio.js';
import { guardarImagenDeProducto } from '../../modulos/productos/imagenes.js';
import { registrarMovimiento } from '../../modulos/stock/stock.servicio.js';
import { hashearPassword } from '../../seguridad/contrasenas.js';
import type { Rol } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { migrar } from '../migrar.js';
import { asegurarPlataforma } from '../plataforma.js';
import { crearPool, enTransaccion, type Cliente } from '../pool.js';

/**
 * Demostración «definitiva»: una distribuidora de San Juan con zonas REALES (departamentos del Gran San Juan), 24
 * comercios ficticios, un
 * catálogo de productos y etiquetas, con precios mayoristas aproximados (IVA incluido, referencia octubre de 2026), tres meses de ventas ya entregadas y cobradas (con algunas
 * deudas en plazo y vencidas) y, para probar el reparto, pedidos preparados para entregar hoy en todas las zonas.
 */

export interface OpcionesDemoDefinitiva {
  password: string;
  dueno?: { nombre: string; email: string; password: string };
}

export interface ResumenDemoDefinitiva {
  dueno: string;
  distribuidora: string;
  usuarios: { rol: string; email: string }[];
  zonas: number;
  productos: number;
  comercios: number;
  entregados: number;
  pedidosParaRepartir: number;
  /** Etiquetas cargadas (marcas y grupos de productos). */
  etiquetas: number;
  /** Ofertas cargadas (vigentes, una programada, una vencida y una promoción de tres gaseosas). */
  ofertas: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// Zonas de reparto: siete departamentos reales del Gran San Juan. Los días son los de entrega (1 = lunes … 7 = domingo).
// Los comercios son comercios ficticios (ver demo-comercios.ts).
// ---------------------------------------------------------------------------------------------------------------------
export interface ZonaDemo {
  nombre: string;
  dias: number[];
}

export const ZONAS_DEMO: ZonaDemo[] = [
  { nombre: 'Capital', dias: [1, 3, 5] },
  { nombre: 'Rivadavia', dias: [2, 4] },
  { nombre: 'Santa Lucía', dias: [3, 6] },
  { nombre: 'Albardón', dias: [2, 5] },
  { nombre: 'Rawson', dias: [1, 4] },
  { nombre: 'Chimbas', dias: [3, 5] },
  { nombre: 'Pocito', dias: [4, 6] },
];

type Tipo = TipoDeLocal;

export type ComercioDemo = LocalDeLaDemo;

/** Los comercios de la demostración: comercios ficticios de San Juan con datos de contacto y de cuenta ficticios. */
export const COMERCIOS_DEMO: ComercioDemo[] = LOCALES_DE_LA_DEMO;

// ---------------------------------------------------------------------------------------------------------------------
// Catálogo: productos reales de distribuidora de kioscos y almacenes. Precio por bulto (caja, pack, display…) con IVA
// incluido, calculado como precio mayorista por unidad × unidades por bulto. Son valores aproximados de referencia.
// ---------------------------------------------------------------------------------------------------------------------
type Unidad = 'caja' | 'pack' | 'display';

/** [código, nombre, categoría, unidad, unidades por bulto, precio por unidad (IVA incl.), IVA %, stock final, stock mínimo] */
type FilaProducto = [string, string, string, Unidad, number, number, number, number, number];

export const PRODUCTOS_DEMO: FilaProducto[] = [
  // Bebidas
  ['COC-225', 'Coca-Cola 2,25 L', 'Bebidas', 'pack', 6, 4150, 21, 140, 40],
  ['COC-ZER', 'Coca-Cola Sin Azúcar 2,25 L', 'Bebidas', 'pack', 6, 4150, 21, 90, 30],
  ['SPR-225', 'Sprite 2,25 L', 'Bebidas', 'pack', 6, 3900, 21, 70, 25],
  ['FAN-225', 'Fanta Naranja 2,25 L', 'Bebidas', 'pack', 6, 3900, 21, 70, 25],
  ['PEP-225', 'Pepsi 2,25 L', 'Bebidas', 'pack', 6, 3500, 21, 60, 20],
  ['SET-225', '7Up 2,25 L', 'Bebidas', 'pack', 6, 3500, 21, 45, 15],
  ['VIL-2L', 'Agua Villavicencio sin gas 2 L', 'Bebidas', 'pack', 6, 1700, 21, 100, 30],
  ['VIL-GAS', 'Agua Villavicencio con gas 1,5 L', 'Bebidas', 'pack', 6, 1250, 21, 90, 30],
  ['CEP-NAR', 'Jugo Cepita Naranja 1 L', 'Bebidas', 'pack', 12, 2250, 21, 55, 18],
  ['GAT-500', 'Gatorade Naranja 500 ml', 'Bebidas', 'pack', 12, 2050, 21, 48, 15],
  ['SPE-250', 'Speed Energy 250 ml', 'Bebidas', 'display', 24, 1150, 21, 35, 12],
  ['QUI-473', 'Cerveza Quilmes Clásica lata 473 ml', 'Bebidas', 'display', 24, 1550, 21, 40, 15],
  ['BRA-750', 'Fernet Branca 750 ml', 'Bebidas', 'caja', 6, 14400, 21, 3, 6], // por debajo del mínimo: alerta de stock
  ['TOR-1L', 'Vino Toro tinto 1 L (brik)', 'Bebidas', 'caja', 12, 1850, 21, 30, 10],
  // Almacén
  ['YER-PLA', 'Yerba mate Playadito 1 kg', 'Almacén', 'caja', 10, 4150, 21, 80, 25],
  ['YER-TAR', 'Yerba mate Taragüí 1 kg', 'Almacén', 'caja', 10, 4450, 21, 60, 20],
  ['YER-ROS', 'Yerba mate Rosamonte 1 kg', 'Almacén', 'caja', 10, 4100, 21, 45, 15],
  ['AZU-LED', 'Azúcar Ledesma 1 kg', 'Almacén', 'caja', 10, 1250, 21, 110, 30],
  ['HAR-PUR', 'Harina de trigo 000 Pureza 1 kg', 'Almacén', 'caja', 10, 1000, 10.5, 95, 30],
  ['ARR-GAL', 'Arroz Gallo Oro 1 kg', 'Almacén', 'caja', 10, 1950, 21, 70, 20],
  ['FID-MAT', 'Fideos Matarazzo Spaghetti 500 g', 'Almacén', 'pack', 12, 1450, 21, 85, 25],
  ['FID-LUC', 'Fideos Lucchetti Tirabuzón 500 g', 'Almacén', 'pack', 12, 1400, 21, 80, 25],
  ['ACE-COC', 'Aceite de girasol Cocinero 900 ml', 'Almacén', 'caja', 12, 2750, 21, 50, 15],
  ['PUR-ARC', 'Puré de tomate Arcor 520 g', 'Almacén', 'caja', 12, 1050, 21, 60, 18],
  ['SAL-CEL', 'Sal fina Celusal 500 g', 'Almacén', 'caja', 20, 650, 21, 40, 12],
  ['CAF-DOL', 'Café instantáneo Nescafé Dolca 170 g', 'Almacén', 'caja', 12, 5900, 21, 5, 6], // alerta de stock
  ['MAT-VIR', 'Mate cocido La Virginia x 25 saquitos', 'Almacén', 'caja', 24, 1100, 21, 35, 12],
  // Galletitas y snacks
  ['TRA-303', 'Galletitas Traviata 303 g', 'Galletitas y snacks', 'pack', 12, 1500, 21, 65, 20],
  ['ORE-117', 'Galletitas Oreo 117 g', 'Galletitas y snacks', 'display', 20, 1350, 21, 4, 8], // alerta de stock
  ['CRI-300', 'Galletitas Criollitas 300 g', 'Galletitas y snacks', 'pack', 12, 1300, 21, 55, 18],
  ['PEP-119', 'Galletitas Pepitos 119 g', 'Galletitas y snacks', 'display', 20, 1450, 21, 38, 12],
  ['LAY-134', "Papas fritas Lay's Clásicas 134 g", 'Galletitas y snacks', 'caja', 12, 3300, 21, 30, 10],
  ['PRI-124', 'Pringles Original 124 g', 'Galletitas y snacks', 'caja', 12, 5400, 21, 6, 8], // alerta de stock
  ['MAN-PEH', 'Maní salado Pehuamar 200 g', 'Galletitas y snacks', 'caja', 20, 1650, 21, 28, 10],
  // Golosinas
  ['GUA-24', 'Alfajor Guaymallén x 24', 'Golosinas', 'display', 24, 540, 21, 70, 20],
  ['JOR-TRI', 'Alfajor Jorgito triple x 24', 'Golosinas', 'display', 24, 1100, 21, 36, 12],
  ['CAP-ESP', 'Alfajor Capitán del Espacio x 24', 'Golosinas', 'display', 24, 1000, 21, 32, 10],
  ['BEL-20', 'Chicles Beldent x 20', 'Golosinas', 'display', 20, 560, 21, 60, 18],
  ['MOG-80', 'Gomitas Mogul 80 g x 20', 'Golosinas', 'display', 20, 750, 21, 44, 14],
  ['BON-30', 'Bombones Bon o Bon x 30', 'Golosinas', 'display', 30, 350, 21, 50, 15],
  ['MIL-100', 'Chocolate Milka Leche 100 g x 20', 'Golosinas', 'display', 20, 3000, 21, 22, 8],
  // Limpieza
  ['LAV-AYU', 'Lavandina Ayudín 1 L', 'Limpieza', 'caja', 12, 1400, 21, 38, 12],
];

const CATEGORIAS = ['Bebidas', 'Almacén', 'Galletitas y snacks', 'Golosinas', 'Limpieza'];
const PRODUCTOS_CON_POCO_STOCK = new Set(['BRA-750', 'CAF-DOL', 'ORE-117', 'PRI-124']);

// ---------------------------------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------------------------------
function cuitValido(prefijo: '20' | '27' | '30', desde: number): string {
  for (let doc = desde; ; doc++) {
    const cuit = armarCuit(prefijo, doc);
    if (cuit) return cuit;
  }
}

/** Generador pseudoaleatorio con semilla: la demostración sale siempre igual. */
function crearAzar(semilla: number): { siguiente: () => number; entero: (min: number, max: number) => number; elegir: <T>(lista: readonly T[]) => T } {
  let a = semilla >>> 0;
  const siguiente = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { siguiente, entero: (min, max) => min + Math.floor(siguiente() * (max - min + 1)), elegir: (lista) => lista[Math.floor(siguiente() * lista.length)]! };
}

const slug = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');

const emailDe = (c: ComercioDemo): string => `${slug(c.nombre)}@example.com`;

async function actor(pool: Pool, email: string): Promise<UsuarioAutenticado> {
  const { rows } = await pool.query<{ id: number; distribuidora_id: number; comercio_id: number | null; rol: Rol }>('SELECT id, distribuidora_id, comercio_id, rol FROM usuarios WHERE email = $1', [email]);
  const u = rows[0];
  if (!u) throw new Error(`No existe el usuario ${email}`);
  return { id: u.id, distribuidoraId: u.distribuidora_id, comercioId: u.comercio_id, rol: u.rol, debeCambiarPassword: false };
}

// ---------------------------------------------------------------------------------------------------------------------
// Carga de la distribuidora, zonas, comercios, catálogo y usuarios
// ---------------------------------------------------------------------------------------------------------------------
async function cargarBase(c: Cliente, hash: string, resumen: ResumenDemoDefinitiva): Promise<void> {
  const { rows: planes } = await c.query<{ id: number }>("INSERT INTO planes (nombre, descripcion, precio_mensual) VALUES ('Estándar', 'Hasta 80 comercios', 48000) RETURNING id");
  const { rows: dist } = await c.query<{ id: number }>(
    `INSERT INTO distribuidoras (nombre, razon_social, cuit, condicion_iva, domicilio, inicio_actividades, punto_venta, plazo_pago_dias, plan_id, precio_mensual, dia_vencimiento, latitud, longitud)
     VALUES ('Distribuidora Marquez', 'Marquez Distribuciones S.R.L.', $1, 'responsable_inscripto', 'Av. Ignacio de la Roza 1250 Oeste, Capital, San Juan', '2012-03-01', 1, 7, $2, 48000, 10, -31.5382, -68.5521)
     RETURNING id`,
    [cuitValido('30', 71_234_567), planes[0]!.id],
  );
  const distribuidoraId = dist[0]!.id;

  // Las cuotas del servicio de los últimos cuatro meses, ya pagadas (la distribuidora de la demostración está al día).
  await c.query(
    `INSERT INTO cobros_plataforma (distribuidora_id, periodo, concepto, importe, emitido_en, fecha_vencimiento, estado, pagado_en, medio_pago, referencia)
     SELECT $1, to_char(m, 'YYYY-MM'), 'Servicio SurtidoAPP · plan Estándar · ' || to_char(m, 'MM/YYYY'), 48000, m::date, (m + interval '9 days')::date,
            CASE WHEN (m + interval '9 days')::date <= CURRENT_DATE THEN 'pagado' ELSE 'pendiente' END,
            CASE WHEN (m + interval '9 days')::date <= CURRENT_DATE THEN m + interval '7 days' END,
            CASE WHEN (m + interval '9 days')::date <= CURRENT_DATE THEN 'transferencia' END,
            CASE WHEN (m + interval '9 days')::date <= CURRENT_DATE THEN 'TRF-' || to_char(m, 'YYYYMM') END
     FROM generate_series(date_trunc('month', CURRENT_DATE) - interval '3 months', date_trunc('month', CURRENT_DATE), interval '1 month') AS m`,
    [distribuidoraId],
  );

  const zonaId = new Map<string, number>();
  for (const z of ZONAS_DEMO) {
    const { rows } = await c.query<{ id: number }>('INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, $2, $3) RETURNING id', [distribuidoraId, z.nombre, z.dias]);
    zonaId.set(z.nombre, rows[0]!.id);
  }
  const categoriaId = new Map<string, number>();
  for (const nombre of CATEGORIAS) {
    const { rows } = await c.query<{ id: number }>('INSERT INTO categorias (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id', [distribuidoraId, nombre]);
    categoriaId.set(nombre, rows[0]!.id);
  }

  // El stock arranca alto (así las ventas históricas no se frenan) y al final se ajusta al inventario real de cada producto.
  for (const [codigo, nombre, categoria, unidad, porBulto, precioUnidad, iva] of PRODUCTOS_DEMO) {
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO productos (distribuidora_id, categoria_id, codigo, nombre, unidad_venta, unidades_por_bulto, precio, alicuota_iva, stock_minimo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0) RETURNING id`,
      [distribuidoraId, categoriaId.get(categoria), codigo, nombre, unidad, porBulto, (precioUnidad * porBulto).toFixed(2), iva],
    );
    await registrarMovimiento(c, { distribuidoraId, productoId: rows[0]!.id, tipo: 'ingreso', cantidad: 2000, usuarioId: null, motivo: 'Stock inicial' });
  }

  const comercioId: number[] = [];
  // CUIT ficticios: documentos con muchos ceros (por ejemplo 20-00000107-x), que no corresponden a ninguna persona.
  let doc = 100;
  for (const co of COMERCIOS_DEMO) {
    const cuit = co.iva === 'consumidor_final' ? null : cuitValido(co.iva === 'responsable_inscripto' ? '30' : '20', (doc += 7));
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO comercios (distribuidora_id, zona_id, nombre, razon_social, cuit, condicion_iva, direccion, telefono, email, contacto, limite_credito, latitud, longitud, ubicacion_origen)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'automatica') RETURNING id`,
      [distribuidoraId, zonaId.get(co.zona), co.nombre, co.razon, cuit, co.iva, co.direccion, co.telefono, emailDe(co), co.contacto, co.limite.toFixed(2), co.lat, co.lng],
    );
    comercioId.push(rows[0]!.id);
  }

  const usuarios: { nombre: string; email: string; rol: string; comercio: number | null; comision?: string }[] = [
    { nombre: 'Martín Rojas', email: 'admin@marquez.test', rol: 'admin', comercio: null },
    { nombre: 'Lucía Fernández', email: 'vendedor@marquez.test', rol: 'vendedor', comercio: null },
    { nombre: 'Carolina Ibarra', email: 'administrativo@marquez.test', rol: 'administrativo', comercio: null },
    { nombre: 'Sergio Navarro', email: 'deposito@marquez.test', rol: 'deposito', comercio: null },
    { nombre: 'Diego Aguirre', email: 'repartidor@marquez.test', rol: 'repartidor', comercio: null },
    { nombre: 'Pablo Medina', email: 'preventista@marquez.test', rol: 'preventista', comercio: null, comision: '3.00' },
    { nombre: 'Romina Sosa', email: 'preventista2@marquez.test', rol: 'preventista', comercio: null, comision: '2.50' },
    ...COMERCIOS_DEMO.map((co, i) => ({ nombre: co.contacto, email: emailDe(co), rol: 'comercio', comercio: comercioId[i]! })),
  ];
  for (const u of usuarios) {
    await c.query(
      `INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol, debe_cambiar_password, comision_porcentaje) VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7)`,
      [distribuidoraId, u.comercio, u.nombre, u.email, hash, u.rol, u.comision ?? null],
    );
  }

  // Cartera de cada preventista: cada uno atiende algunas zonas (así todos los comercios tienen quién los visite).
  const CARTERAS: Record<string, string[]> = {
    'preventista@marquez.test': ['Capital', 'Rivadavia', 'Santa Lucía'],
    'preventista2@marquez.test': ['Albardón', 'Rawson', 'Chimbas', 'Pocito'],
  };
  for (const [email, zonas] of Object.entries(CARTERAS)) {
    await c.query(
      `UPDATE comercios SET preventista_id = (SELECT id FROM usuarios WHERE email = $2)
       WHERE distribuidora_id = $1 AND zona_id IN (SELECT id FROM zonas WHERE distribuidora_id = $1 AND nombre = ANY($3::text[]))`,
      [distribuidoraId, email, zonas],
    );
  }

  resumen.distribuidora = 'Distribuidora Marquez';
  resumen.usuarios = usuarios.filter((u) => u.rol !== 'comercio').map((u) => ({ rol: u.rol, email: u.email }));
  resumen.zonas = ZONAS_DEMO.length;
  resumen.productos = PRODUCTOS_DEMO.length;
  resumen.comercios = COMERCIOS_DEMO.length;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ventas: historial de tres meses y pedidos de hoy
// ---------------------------------------------------------------------------------------------------------------------
const PESO_CATEGORIA: Record<Tipo, Record<string, number>> = {
  kiosco: { Bebidas: 4, Golosinas: 4, 'Galletitas y snacks': 3, Almacén: 1, Limpieza: 0 },
  almacen: { Bebidas: 3, Golosinas: 1, 'Galletitas y snacks': 2, Almacén: 5, Limpieza: 2 },
  autoservicio: { Bebidas: 4, Golosinas: 2, 'Galletitas y snacks': 3, Almacén: 5, Limpieza: 3 },
};
const ITEMS: Record<Tipo, [number, number]> = { kiosco: [3, 5], almacen: [4, 7], autoservicio: [5, 9] };
const CANTIDAD_MAXIMA: Record<Tipo, number> = { kiosco: 2, almacen: 3, autoservicio: 5 };

interface Linea {
  codigo: string;
  cantidad: number;
}

function armarCanasta(azar: ReturnType<typeof crearAzar>, co: ComercioDemo, opciones: { sinStockBajo?: boolean; tope?: number } = {}): Linea[] {
  const [minItems, maxItems] = ITEMS[co.tipo];
  const pesos = PESO_CATEGORIA[co.tipo];
  const candidatos = PRODUCTOS_DEMO.filter((p) => !(opciones.sinStockBajo && PRODUCTOS_CON_POCO_STOCK.has(p[0])) && (pesos[p[2]] ?? 0) > 0);
  const elegidos = new Map<string, Linea>();
  const n = azar.entero(minItems, maxItems);
  let intentos = 0;
  while (elegidos.size < n && intentos++ < 200) {
    // Se sortea por peso de categoría: los kioscos piden más bebidas y golosinas; los almacenes, más almacén.
    const p = azar.elegir(candidatos);
    if (azar.siguiente() * 5 > (pesos[p[2]] ?? 0)) continue;
    if (!elegidos.has(p[0])) elegidos.set(p[0], { codigo: p[0], cantidad: azar.entero(1, CANTIDAD_MAXIMA[co.tipo]) });
  }
  const precio = (codigo: string): number => {
    const p = PRODUCTOS_DEMO.find((x) => x[0] === codigo)!;
    return p[4] * p[5];
  };
  const total = (): number => [...elegidos.values()].reduce((s, l) => s + l.cantidad * precio(l.codigo), 0);
  // Se recorta para que ningún pedido pase del tope de crédito del comercio.
  const tope = opciones.tope ?? co.limite * 0.28;
  while (total() > tope && elegidos.size > 1) {
    const mayor = [...elegidos.values()].sort((a, b) => b.cantidad * precio(b.codigo) - a.cantidad * precio(a.codigo))[0]!;
    if (mayor.cantidad > 1) mayor.cantidad -= 1;
    else elegidos.delete(mayor.codigo);
  }
  return [...elegidos.values()];
}

interface Contexto {
  pool: Pool;
  pedidos: ServicioPedidos;
  gestion: ServicioGestionPedidos;
  cobranzas: ServicioCobranzas;
  admin: UsuarioAutenticado;
  productoId: Map<string, number>;
  azar: ReturnType<typeof crearAzar>;
}

const lineasDe = (ctx: Contexto, canasta: Linea[]) => canasta.map((l) => ({ productoId: ctx.productoId.get(l.codigo)!, cantidad: l.cantidad }));

/** Días hacia atrás de cada pedido histórico de un comercio, de más viejo a más nuevo, según su perfil de pago. */
function calendario(azar: ReturnType<typeof crearAzar>, co: ComercioDemo): number[] {
  const cantidad = co.tipo === 'kiosco' ? azar.entero(5, 8) : azar.entero(6, 10);
  const dias: number[] = [];
  let dia = azar.entero(80, 88);
  for (let i = 0; i < cantidad; i++) {
    dias.push(dia);
    dia -= azar.entero(6, 13);
    if (dia < 14) break;
  }
  // Un comercio inactivo dejó de pedir hace semanas: se descartan sus pedidos más recientes.
  if (co.perfil === 'inactivo') {
    const desde = azar.entero(24, 34);
    return dias.filter((d) => d >= desde).sort((a, b) => b - a);
  }
  // Los dos últimos pedidos marcan si el comercio está al día, debe en plazo o tiene deuda vencida.
  if (co.perfil === 'debe_en_plazo') dias.push(azar.entero(4, 6), azar.entero(1, 3));
  else if (co.perfil === 'vencido') dias.push(azar.entero(18, 24), azar.entero(10, 13));
  else dias.push(azar.entero(2, 5));
  return dias.sort((a, b) => b - a);
}

async function cargarHistorial(ctx: Contexto): Promise<{ pedidos: { id: number; dias: number }[]; pagos: { id: number; dias: number }[] }> {
  const pedidosHechos: { id: number; dias: number }[] = [];
  const pagosHechos: { id: number; dias: number }[] = [];
  let numeroPago = 0;
  const repartidor = await actor(ctx.pool, 'repartidor@marquez.test');
  for (const co of COMERCIOS_DEMO) {
    const comercio = await actor(ctx.pool, emailDe(co));
    const dias = calendario(ctx.azar, co);
    const sinPagar = co.perfil === 'al_dia' || co.perfil === 'inactivo' ? 0 : 2;
    for (let i = 0; i < dias.length; i++) {
      const { pedido } = await ctx.pedidos.crear(comercio, { lineas: lineasDe(ctx, armarCanasta(ctx.azar, co)) }, null);
      const r = await ctx.gestion.confirmar(ctx.admin, pedido.id, {}, null);
      if (!r.confirmado) throw new Error(`El pedido histórico de ${co.nombre} quedó en revisión: revisar los límites de crédito de la demostración.`);
      await ctx.gestion.preparar(ctx.admin, pedido.id, null);
      await ctx.gestion.entregar(ctx.admin, pedido.id, null);
      pedidosHechos.push({ id: pedido.id, dias: dias[i]! });
      // Se cobra cada pedido unos días después de entregado, menos los últimos del perfil «debe» o «vencido».
      if (i < dias.length - sinPagar) {
        const medio = ctx.azar.elegir(['efectivo', 'transferencia', 'transferencia', 'mercado_pago'] as const);
        // El efectivo lo cobra el repartidor en la puerta; lo demás lo registra la administración.
        const { pago } = await ctx.cobranzas.registrarPago(
          medio === 'efectivo' ? repartidor : ctx.admin,
          { comercioId: comercio.comercioId!, monto: String(Number(pedido.total).toFixed(2)), medio, referencia: medio === 'transferencia' ? `TRF-${ctx.azar.entero(100000, 999999)}` : null, claveIdempotencia: `demo-${++numeroPago}-${co.nombre.length}` },
          null,
        );
        pagosHechos.push({ id: pago.id, dias: Math.max(0, dias[i]! - ctx.azar.entero(2, 9)) });
      }
    }
  }
  return { pedidos: pedidosHechos, pagos: pagosHechos };
}

/** Corre las fechas hacia atrás: los registros históricos son inmodificables, así que se desactivan sus protecciones solo durante esta corrección. */
async function correrFechas(pool: Pool, pedidos: { id: number; dias: number }[], pagos: { id: number; dias: number }[]): Promise<void> {
  const tablas = ['pedido_estados_historial', 'movimientos_cuenta', 'movimientos_stock', 'pagos'];
  await enTransaccion(pool, async (c) => {
    for (const t of tablas) await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    for (const h of pedidos) {
      const k = `${h.dias} days`;
      await c.query("UPDATE pedidos SET creado_en = creado_en - $2::interval, fecha_entrega = (CURRENT_DATE - $2::interval)::date WHERE id = $1", [h.id, k]);
      await c.query('UPDATE pedido_estados_historial SET creado_en = creado_en - $2::interval WHERE pedido_id = $1', [h.id, k]);
      await c.query('UPDATE movimientos_cuenta SET creado_en = creado_en - $2::interval, fecha_vencimiento = fecha_vencimiento - $2::interval WHERE pedido_id = $1', [h.id, k]);
      await c.query('UPDATE movimientos_stock SET creado_en = creado_en - $2::interval WHERE pedido_id = $1', [h.id, k]);
    }
    for (const p of pagos) {
      const k = `${p.dias} days`;
      await c.query('UPDATE pagos SET creado_en = NOW() - $2::interval WHERE id = $1', [p.id, k]);
      await c.query('UPDATE movimientos_cuenta SET creado_en = NOW() - $2::interval WHERE pago_id = $1', [p.id, k]);
    }
    for (const t of tablas) await c.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
  });
}

/** Deja el stock de cada producto en su valor real de inventario y fija los mínimos (los productos con poco stock muestran su alerta). */
/**
 * Productos con mucho más stock del que se vende (compras de más): son los que la pestaña Existencias marca como de baja
 * rotación. Todo lo demás queda con unos 20 a 45 días de venta, y los de poco stock, justo bajo su mínimo (alertas).
 */
const PRODUCTOS_SOBRESTOCKEADOS = new Set(['LAV-AYU', 'MIL-100', 'SAL-CEL', 'MAN-PEH', 'TOR-1L', 'CRI-300']);

/**
 * Deja el stock y el mínimo de cada producto en proporción a lo que realmente se vendió en los últimos 90 días: el stock
 * alcanza para 20 a 45 días (o 150 en los sobrestockeados) y el mínimo equivale a unos 10 días de venta. Así las alertas,
 * las existencias y la rotación cuentan una historia coherente. Los productos con alerta mantienen su stock bajo a propósito.
 */
async function ajustarInventario(pool: Pool, distribuidoraId: number): Promise<void> {
  await enTransaccion(pool, async (c) => {
    const { rows: ventas } = await c.query<{ producto_id: number; vendido: number }>(
      "SELECT producto_id, -SUM(cantidad)::int AS vendido FROM movimientos_stock WHERE distribuidora_id = $1 AND tipo = 'egreso_pedido' AND creado_en >= NOW() - INTERVAL '90 days' GROUP BY producto_id",
      [distribuidoraId],
    );
    const vendidoPor = new Map(ventas.map((v) => [v.producto_id, v.vendido]));
    for (const [i, [codigo, , , , , , , stockFinal, minimoFijo]] of PRODUCTOS_DEMO.entries()) {
      const { rows } = await c.query<{ id: number; stock: number }>('SELECT id, stock FROM productos WHERE distribuidora_id = $1 AND codigo = $2 FOR UPDATE', [distribuidoraId, codigo]);
      const p = rows[0]!;
      let objetivo = stockFinal;
      let minimo = minimoFijo;
      if (!PRODUCTOS_CON_POCO_STOCK.has(codigo)) {
        const ritmo = (vendidoPor.get(p.id) ?? 0) / 90;
        const dias = PRODUCTOS_SOBRESTOCKEADOS.has(codigo) ? 150 : 20 + ((i * 7) % 26);
        minimo = Math.max(3, Math.round(ritmo * 10));
        objetivo = Math.max(Math.ceil(ritmo * dias), minimo + 8);
      }
      await c.query('UPDATE productos SET stock_minimo = $2 WHERE id = $1', [p.id, minimo]);
      if (objetivo !== p.stock) {
        await registrarMovimiento(c, { distribuidoraId, productoId: p.id, tipo: 'ajuste', cantidad: objetivo - p.stock, usuarioId: null, motivo: 'Inventario físico' });
      }
    }
  });
}

type Hasta = 'pendiente' | 'confirmado' | 'preparado' | 'entregado';

/** Pedidos del día: preparados para repartir en todas las zonas, algunos atrasados, y otros en cada estado del circuito. */
/** Etiquetas de ejemplo: marcas, grupos de productos y usos, para armar promociones («Coca-Cola», «Gaseosas», «Para el kiosco»…). */
export const ETIQUETAS_DEMO: [nombre: string, codigos: string[]][] = [
  ['Coca-Cola', ['COC-225', 'COC-ZER']],
  ['Gaseosas', ['COC-225', 'COC-ZER', 'SPR-225', 'FAN-225', 'PEP-225', 'SET-225']],
  ['Aguas', ['VIL-2L', 'VIL-GAS']],
  ['Jugos y energizantes', ['CEP-NAR', 'GAT-500', 'SPE-250']],
  ['Bebidas con alcohol', ['QUI-473', 'BRA-750', 'TOR-1L']],
  ['Yerbas', ['YER-PLA', 'YER-TAR', 'YER-ROS']],
  ['Infusiones', ['YER-PLA', 'YER-TAR', 'YER-ROS', 'MAT-VIR', 'CAF-DOL']],
  ['Fideos', ['FID-MAT', 'FID-LUC']],
  ['Almacén básico', ['AZU-LED', 'HAR-PUR', 'ARR-GAL', 'FID-MAT', 'FID-LUC', 'ACE-COC', 'PUR-ARC', 'SAL-CEL']],
  ['Alfajores', ['GUA-24', 'JOR-TRI', 'CAP-ESP']],
  ['Galletitas dulces', ['ORE-117', 'PEP-119']],
  ['Galletitas saladas', ['TRA-303', 'CRI-300']],
  ['Snacks', ['PRI-124', 'LAY-134', 'MAN-PEH']],
  ['Golosinas', ['BEL-20', 'MOG-80', 'BON-30', 'MIL-100']],
  ['Para el kiosco', ['BEL-20', 'MOG-80', 'BON-30', 'MIL-100', 'GUA-24', 'JOR-TRI', 'CAP-ESP', 'PRI-124', 'LAY-134', 'SPE-250', 'GAT-500']],
  ['Limpieza e higiene', ['LAV-AYU']],
  ['Arcor', ['BON-30', 'MOG-80', 'PUR-ARC']],
  ['Molinos', ['FID-MAT', 'FID-LUC', 'ARR-GAL', 'ACE-COC']],
  ['Mondelēz', ['ORE-117', 'PEP-119', 'TRA-303', 'MIL-100']],
];

async function cargarEtiquetas(ctx: Contexto): Promise<number> {
  for (const [nombre, codigos] of ETIQUETAS_DEMO) {
    const { rows } = await ctx.pool.query<{ id: number }>('INSERT INTO etiquetas (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id', [ctx.admin.distribuidoraId, nombre]);
    await ctx.pool.query(
      'INSERT INTO producto_etiquetas (distribuidora_id, producto_id, etiqueta_id) SELECT $1, p, $2 FROM unnest($3::int[]) AS p',
      [ctx.admin.distribuidoraId, rows[0]!.id, codigos.map((codigo) => ctx.productoId.get(codigo)!)],
    );
  }
  return ETIQUETAS_DEMO.length;
}

/** Fotos de los productos, una por código (`COC-225.jpg`). El que no tiene archivo queda con la ilustración que arma la app. */
const DIRECTORIO_FOTOS = fileURLToPath(new URL('../../../assets/demo/productos/', import.meta.url));

async function cargarFotos(ctx: Contexto): Promise<void> {
  for (const [codigo] of PRODUCTOS_DEMO) {
    const archivo = join(DIRECTORIO_FOTOS, `${codigo}.jpg`);
    if (!existsSync(archivo)) continue;
    const url = await guardarImagenDeProducto(ctx.pool, ctx.admin.distribuidoraId, readFileSync(archivo));
    await ctx.pool.query('UPDATE productos SET imagen_url = $2 WHERE id = $1', [ctx.productoId.get(codigo), url]);
  }
}

/** El afiche de la promoción de varios productos (`backend/assets/demo/promociones/`). */
const DIRECTORIO_AFICHES = fileURLToPath(new URL('../../../assets/demo/promociones/', import.meta.url));

/**
 * Ofertas para mostrar: seis vigentes (con distinto descuento y vigencia), una programada para la semana que viene, una
 * ya vencida y una promoción de varios productos («Semana de las gaseosas»). Se cargan después de las ventas, así el historial se arma con los precios normales.
 */
async function cargarOfertas(ctx: Contexto): Promise<number> {
  const ofertas: [codigo: string, descuento: number, desdeDias: number, hastaDias: number][] = [
    ['COC-225', 12, -2, 5],
    ['PEP-225', 15, 0, 3],
    ['YER-PLA', 10, -1, 9],
    ['ACE-COC', 8, 0, 6],
    ['GUA-24', 18, -3, 2],
    ['TRA-303', 10, -1, 12],
    ['QUI-473', 10, 7, 14], // programada
    ['SAL-CEL', 20, -12, -3], // vencida
  ];
  for (const [codigo, descuento, desdeDias, hastaDias] of ofertas) {
    const precio = PRODUCTOS_DEMO.find((p) => p[0] === codigo)!;
    const normal = precio[5] * precio[4];
    // Precio de oferta redondeado a los $50 más cercanos hacia abajo (como se ponen en un mayorista).
    const promocional = Math.floor((normal * (100 - descuento)) / 100 / 50) * 50;
    await ctx.pool.query(
      `INSERT INTO promociones (distribuidora_id, producto_id, precio_promocional, desde, hasta, creado_por)
       SELECT $1, $2, $3, (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $4::int, (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $5::int, $6`,
      [ctx.admin.distribuidoraId, ctx.productoId.get(codigo), promocional.toFixed(2), desdeDias, hastaDias, ctx.admin.id],
    );
  }
  // Una promoción de varios productos (con título), cargada como lote: tres gaseosas con el mismo descuento.
  const gaseosas = ['SPR-225', 'FAN-225', 'SET-225'];
  const { rows } = await ctx.pool.query<{ lote: string }>('SELECT gen_random_uuid()::text AS lote');
  for (const codigo of gaseosas) {
    const precio = PRODUCTOS_DEMO.find((p) => p[0] === codigo)!;
    const promocional = Math.round((precio[5] * precio[4] * 0.85) / 50) * 50;
    await ctx.pool.query(
      `INSERT INTO promociones (distribuidora_id, producto_id, precio_promocional, desde, hasta, creado_por, lote, titulo)
       SELECT $1, $2, $3, (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 7, $4, $5::uuid, 'Semana de las gaseosas'`,
      [ctx.admin.distribuidoraId, ctx.productoId.get(codigo), promocional.toFixed(2), ctx.admin.id, rows[0]!.lote],
    );
  }
  // Su afiche (el cartel que ve el comercio en su inicio).
  const afiche = join(DIRECTORIO_AFICHES, 'semana-de-las-gaseosas.jpg');
  if (existsSync(afiche)) {
    const url = await guardarImagenDeProducto(ctx.pool, ctx.admin.distribuidoraId, readFileSync(afiche));
    await ctx.pool.query('UPDATE promociones SET imagen_url = $2 WHERE lote = $1::uuid', [rows[0]!.lote, url]);
  }
  return ofertas.length + gaseosas.length;
}

async function cargarPedidosDeHoy(ctx: Contexto): Promise<{ paraRepartir: number }> {
  const porClave = (clave: string): ComercioDemo => COMERCIOS_DEMO.find((c) => c.clave === clave)!;
  let paraRepartir = 0;

  async function pedir(clave: string, hasta: Hasta, dias = 0, opciones: { cancelar?: boolean; canasta?: Linea[] } = {}): Promise<void> {
    const co = porClave(clave);
    const comercio = await actor(ctx.pool, emailDe(co));
    const canasta = opciones.canasta ?? armarCanasta(ctx.azar, co, { sinStockBajo: true });
    const { pedido } = await ctx.pedidos.crear(comercio, { lineas: lineasDe(ctx, canasta) }, null);
    if (opciones.cancelar) {
      await ctx.pedidos.cancelar(ctx.admin, pedido.id, { motivo: null, codigo: 'sin_stock' }, null);
    } else if (hasta !== 'pendiente') {
      const r = await ctx.gestion.confirmar(ctx.admin, pedido.id, {}, null);
      if (r.confirmado && (hasta === 'preparado' || hasta === 'entregado')) await ctx.gestion.preparar(ctx.admin, pedido.id, null);
      if (r.confirmado && hasta === 'entregado') await ctx.gestion.entregar(ctx.admin, pedido.id, null);
    }
    await ctx.pool.query("UPDATE pedidos SET fecha_entrega = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $2::int WHERE id = $1", [pedido.id, dias]);
    if (hasta === 'preparado' && !opciones.cancelar) paraRepartir++;
  }

  // Para repartir hoy: nueve comercios de las siete zonas, más dos pedidos de ayer (atrasados). (Los comercios inactivos no piden.)
  for (const n of ['los-alamos', 'la-parada', 'el-ceibo', 'el-trebol', 'el-parral', 'la-glorieta', 'el-puente', 'la-cumbre', 'dona-rosa']) {
    await pedir(n, 'preparado');
  }
  await pedir('la-colina', 'preparado', -1);
  await pedir('las-vinas', 'preparado', -1);
  // Otros estados del circuito.
  await pedir('el-sol', 'pendiente');
  await pedir('los-olivos', 'pendiente');
  await pedir('el-molino', 'confirmado');
  await pedir('don-hilario', 'confirmado');
  // Supera su límite de crédito ($ 300.000): queda a revisar.
  await pedir('dona-elvira', 'confirmado', 0, { canasta: [{ codigo: 'COC-225', cantidad: 4 }, { codigo: 'QUI-473', cantidad: 4 }, { codigo: 'MIL-100', cantidad: 2 }] });
  await pedir('nueva-era', 'confirmado'); // tiene deuda vencida: queda a revisar
  await pedir('luna', 'pendiente', 0, { cancelar: true }); // cancelado por falta de stock
  return { paraRepartir };
}

// ---------------------------------------------------------------------------------------------------------------------
// Reinicio completo
// ---------------------------------------------------------------------------------------------------------------------
/**
 * BORRA TODO el contenido de la base y deja la demostración definitiva: el dueño de SurtidoAPP (el que ya había, con su
 * contraseña; si no había, el indicado), la distribuidora con sus siete zonas reales, 24 comercios (comercios ficticios), 42 productos (con foto) y etiquetas con precios
 * de referencia, tres meses de ventas cobradas y pedidos listos para repartir hoy. NO se puede deshacer.
 */
export async function reiniciarConDemoDefinitiva(databaseUrl: string, opciones: OpcionesDemoDefinitiva): Promise<ResumenDemoDefinitiva> {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  let dueno: { nombre: string; email: string; password_hash: string } | null = null;
  try {
    try {
      const { rows } = await cliente.query<{ nombre: string; email: string; password_hash: string }>("SELECT nombre, email::text AS email, password_hash FROM usuarios WHERE rol = 'dueno' ORDER BY id LIMIT 1");
      dueno = rows[0] ?? null;
    } catch {
      dueno = null;
    }
    if (!dueno && !opciones.dueno) throw new Error('No hay un dueño de la plataforma para conservar: indicá nombre, email y contraseña del dueño.');
    await cliente.query('DROP SCHEMA public CASCADE');
    await cliente.query('CREATE SCHEMA public');
  } finally {
    await cliente.end();
  }

  await migrar(databaseUrl);
  const pool = crearPool(databaseUrl);
  try {
    const nombreDueno = dueno?.nombre ?? opciones.dueno!.nombre;
    const emailDueno = dueno?.email ?? opciones.dueno!.email;
    const creado = await asegurarPlataforma(pool, { nombre: nombreDueno, email: emailDueno, password: opciones.dueno?.password ?? 'temporal-que-se-reemplaza' });
    const hashDueno = dueno?.password_hash ?? (await hashearPassword(opciones.dueno!.password));
    await pool.query("UPDATE usuarios SET password_hash = $1, debe_cambiar_password = FALSE WHERE rol = 'dueno'", [hashDueno]);
    if (!creado.duenoCreado) throw new Error('No se pudo crear el dueño de la plataforma.');

    const resumen: ResumenDemoDefinitiva = { dueno: emailDueno, distribuidora: '', usuarios: [], zonas: 0, productos: 0, comercios: 0, entregados: 0, pedidosParaRepartir: 0, etiquetas: 0, ofertas: 0 };
    const hash = await hashearPassword(opciones.password);
    await enTransaccion(pool, (c) => cargarBase(c, hash, resumen));

    const pedidos = new ServicioPedidos(pool);
    const ctx: Contexto = {
      pool,
      pedidos,
      gestion: new ServicioGestionPedidos(pool, pedidos),
      cobranzas: new ServicioCobranzas(pool),
      admin: await actor(pool, 'admin@marquez.test'),
      productoId: new Map(),
      azar: crearAzar(20261012),
    };
    const { rows } = await pool.query<{ id: number; codigo: string }>('SELECT id, codigo FROM productos WHERE distribuidora_id = $1', [ctx.admin.distribuidoraId]);
    for (const r of rows) ctx.productoId.set(r.codigo, r.id);

    const historial = await cargarHistorial(ctx);
    resumen.entregados = historial.pedidos.length;
    await correrFechas(pool, historial.pedidos, historial.pagos);
    await ajustarInventario(pool, ctx.admin.distribuidoraId);
    const hoy = await cargarPedidosDeHoy(ctx);
    resumen.pedidosParaRepartir = hoy.paraRepartir;
    await cargarFotos(ctx);
    resumen.etiquetas = await cargarEtiquetas(ctx);
    resumen.ofertas = await cargarOfertas(ctx);
    // Uno de cada tres pedidos lo cargó el preventista en la visita (el resto, el comercio desde la app).
    await pool.query(
      `UPDATE pedidos SET usuario_id = preventista_id
       WHERE distribuidora_id = $1 AND preventista_id IS NOT NULL AND numero % 3 = 0`,
      [ctx.admin.distribuidoraId],
    );
    return resumen;
  } finally {
    await pool.end();
  }
}
