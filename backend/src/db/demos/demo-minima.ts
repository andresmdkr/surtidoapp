import pg, { type Pool } from 'pg';
import { armarCuit } from '../../dominio/cuit.js';
import { ServicioGestionPedidos } from '../../modulos/pedidos/gestion.servicio.js';
import { ServicioPedidos } from '../../modulos/pedidos/pedidos.servicio.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import type { Rol } from '../../seguridad/permisos.js';
import { registrarMovimiento } from '../../modulos/stock/stock.servicio.js';
import { hashearPassword } from '../../seguridad/contrasenas.js';
import { migrar } from '../migrar.js';
import { asegurarPlataforma } from '../plataforma.js';
import { crearPool, enTransaccion, type Cliente } from '../pool.js';

export interface OpcionesDemoMinima {
  /** Contraseña de los usuarios de la distribuidora de ejemplo. */
  password: string;
  /** Dueño a crear si la base no tiene uno (si ya hay uno, se conserva tal cual, con su contraseña). */
  dueno?: { nombre: string; email: string; password: string };
}

export interface ResumenDemoMinima {
  dueno: string;
  distribuidora: string;
  usuarios: { rol: string; email: string }[];
  productos: number;
  comercios: number;
  ventas: number;
}

const ZONAS = [
  { nombre: 'Capital · Centro', dias: [1, 3, 5] },
  { nombre: 'Zona Sur', dias: [2, 4] },
];

const CATEGORIAS = ['Almacén', 'Bebidas', 'Golosinas'];

/** [código, nombre, categoría, unidad, unidades por bulto, precio con IVA, stock inicial, stock mínimo] */
const PRODUCTOS: [string, string, string, string, number, number, number, number][] = [
  ['YER-001', 'Yerba mate Playadito 1 kg', 'Almacén', 'caja', 10, 62000, 40, 12],
  ['AZU-001', 'Azúcar Ledesma 1 kg', 'Almacén', 'caja', 10, 18500, 60, 15],
  ['FID-001', 'Fideos Lucchetti 500 g', 'Almacén', 'pack', 12, 14400, 35, 10],
  ['GAL-001', 'Galletitas Traviata 303 g', 'Almacén', 'pack', 12, 17400, 30, 10],
  ['COC-001', 'Coca-Cola 2,25 L', 'Bebidas', 'pack', 6, 24000, 50, 20],
  ['AGU-001', 'Agua sin gas Ser 2 L', 'Bebidas', 'pack', 6, 9000, 45, 12],
  ['ALF-001', 'Alfajor Guaymallén x 24', 'Golosinas', 'display', 24, 13200, 6, 10], // por debajo del mínimo: muestra una alerta
  ['CHI-001', 'Chicles Beldent', 'Golosinas', 'display', 20, 8500, 25, 8],
];

function cuitValido(prefijo: '20' | '27' | '30', desde: number): string {
  for (let doc = desde; ; doc++) {
    const cuit = armarCuit(prefijo, doc);
    if (cuit) return cuit;
  }
}

/** Datos mínimos de la distribuidora de ejemplo: lo justo para probar todo el recorrido sin ruido. */
async function cargarDistribuidora(c: Cliente, hash: string, resumen: ResumenDemoMinima): Promise<void> {
  const { rows: planes } = await c.query<{ id: number }>("INSERT INTO planes (nombre, descripcion, precio_mensual) VALUES ('Estándar', 'Hasta 80 comercios', 48000) RETURNING id");
  const { rows: dist } = await c.query<{ id: number }>(
    `INSERT INTO distribuidoras (nombre, razon_social, cuit, condicion_iva, domicilio, inicio_actividades, punto_venta, plazo_pago_dias, plan_id, precio_mensual, dia_vencimiento, latitud, longitud)
     VALUES ('Distribuidora Marquez', 'Marquez Distribuciones S.R.L.', $1, 'responsable_inscripto', 'Av. Ignacio de la Roza 1250 Oeste, San Juan', '2012-03-01', 1, 7, $2, 48000, 10, -31.5382, -68.5521)
     RETURNING id`,
    [cuitValido('30', 71_234_567), planes[0]!.id],
  );
  const distribuidoraId = dist[0]!.id;

  const zonaId = new Map<string, number>();
  for (const z of ZONAS) {
    const { rows } = await c.query<{ id: number }>('INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, $2, $3) RETURNING id', [distribuidoraId, z.nombre, z.dias]);
    zonaId.set(z.nombre, rows[0]!.id);
  }
  const categoriaId = new Map<string, number>();
  for (const nombre of CATEGORIAS) {
    const { rows } = await c.query<{ id: number }>('INSERT INTO categorias (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id', [distribuidoraId, nombre]);
    categoriaId.set(nombre, rows[0]!.id);
  }

  for (const [codigo, nombre, categoria, unidad, porBulto, precio, stock, minimo] of PRODUCTOS) {
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO productos (distribuidora_id, categoria_id, codigo, nombre, unidad_venta, unidades_por_bulto, precio, alicuota_iva, stock_minimo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 21, $8) RETURNING id`,
      [distribuidoraId, categoriaId.get(categoria), codigo, nombre, unidad, porBulto, precio.toFixed(2), minimo],
    );
    // El stock nunca se escribe a mano: entra con un movimiento, como cualquier otro ingreso.
    await registrarMovimiento(c, { distribuidoraId, productoId: rows[0]!.id, tipo: 'ingreso', cantidad: stock, usuarioId: null, motivo: 'Stock inicial' });
  }

  const comercios = [
    { nombre: 'Kiosco Don Pepe', razon: 'Don Pepe S.R.L.', cuit: cuitValido('30', 30_111_222), iva: 'responsable_inscripto', zona: 'Capital · Centro', direccion: 'Mitre 450, San Juan', contacto: 'José Ferreyra', email: 'kiosco.don.pepe@example.com', limite: 300000, lat: -31.5352, lng: -68.5321 },
    { nombre: 'Kiosco La Esquina', razon: 'Marta Gómez', cuit: null, iva: 'consumidor_final', zona: 'Zona Sur', direccion: 'Av. Libertador 1020, San Juan', contacto: 'Marta Gómez', email: 'kiosco.la.esquina@example.com', limite: 100000, lat: -31.5301, lng: -68.5667 },
  ];
  const comercioId: number[] = [];
  for (const co of comercios) {
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO comercios (distribuidora_id, zona_id, nombre, razon_social, cuit, condicion_iva, direccion, telefono, email, contacto, limite_credito, latitud, longitud, ubicacion_origen)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '264 4000-000', $8, $9, $10, $11, $12, 'automatica') RETURNING id`,
      [distribuidoraId, zonaId.get(co.zona), co.nombre, co.razon, co.cuit, co.iva, co.direccion, co.email, co.contacto, co.limite.toFixed(2), co.lat, co.lng],
    );
    comercioId.push(rows[0]!.id);
  }

  const usuarios: { nombre: string; email: string; rol: string; comercio: number | null }[] = [
    { nombre: 'Martín Rojas', email: 'admin@marquez.test', rol: 'admin', comercio: null },
    { nombre: 'Lucía Fernández', email: 'vendedor@marquez.test', rol: 'vendedor', comercio: null },
    { nombre: 'Carolina Ibarra', email: 'administrativo@marquez.test', rol: 'administrativo', comercio: null },
    { nombre: 'Sergio Navarro', email: 'deposito@marquez.test', rol: 'deposito', comercio: null },
    { nombre: 'Diego Aguirre', email: 'repartidor@marquez.test', rol: 'repartidor', comercio: null },
    ...comercios.map((co, i) => ({ nombre: co.contacto, email: co.email, rol: 'comercio', comercio: comercioId[i]! })),
  ];
  for (const u of usuarios) {
    await c.query(
      `INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol, debe_cambiar_password)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE)`,
      [distribuidoraId, u.comercio, u.nombre, u.email, hash, u.rol],
    );
  }

  resumen.distribuidora = 'Distribuidora Marquez';
  resumen.usuarios = usuarios.map((u) => ({ rol: u.rol, email: u.email }));
  resumen.productos = PRODUCTOS.length;
  resumen.comercios = comercios.length;
}

/** [comercio (email), hace cuántos días, [código de producto, cantidad][]] */
const VENTAS: [string, number, [string, number][]][] = [
  ['kiosco.don.pepe@example.com', 5, [['COC-001', 2], ['AGU-001', 1]]],
  ['kiosco.la.esquina@example.com', 3, [['YER-001', 1], ['AZU-001', 1], ['CHI-001', 2]]],
  ['kiosco.don.pepe@example.com', 1, [['FID-001', 2], ['GAL-001', 1]]],
];

async function actor(pool: Pool, email: string): Promise<UsuarioAutenticado> {
  const { rows } = await pool.query<{ id: number; distribuidora_id: number; comercio_id: number | null; rol: Rol }>(
    'SELECT id, distribuidora_id, comercio_id, rol FROM usuarios WHERE email = $1',
    [email],
  );
  const u = rows[0]!;
  return { id: u.id, distribuidoraId: u.distribuidora_id, comercioId: u.comercio_id, rol: u.rol, debeCambiarPassword: false };
}

/**
 * Carga unas pocas ventas ya entregadas, en días distintos, recorriendo el circuito real (pedido → confirmado →
 * preparado → entregado) para que stock, cuenta corriente y reportes queden coherentes. Después se corren las
 * fechas hacia atrás: los registros históricos son inmodificables, así que se desactivan sus protecciones solo
 * durante esa corrección, dentro de una transacción.
 */
async function cargarVentas(pool: Pool): Promise<number> {
  const pedidos = new ServicioPedidos(pool);
  const gestion = new ServicioGestionPedidos(pool, pedidos);
  const admin = await actor(pool, 'admin@marquez.test');
  const hechos: { id: number; dias: number }[] = [];
  for (const [email, dias, lineas] of VENTAS) {
    const comercio = await actor(pool, email);
    const { rows } = await pool.query<{ id: number; codigo: string }>('SELECT id, codigo FROM productos WHERE distribuidora_id = $1', [admin.distribuidoraId]);
    const idPorCodigo = new Map(rows.map((r) => [r.codigo, r.id]));
    const { pedido } = await pedidos.crear(comercio, { lineas: lineas.map(([codigo, cantidad]) => ({ productoId: idPorCodigo.get(codigo)!, cantidad })) }, null);
    await gestion.confirmar(admin, pedido.id, {}, null);
    await gestion.preparar(admin, pedido.id, null);
    await gestion.entregar(admin, pedido.id, null);
    hechos.push({ id: pedido.id, dias });
  }
  await enTransaccion(pool, async (c) => {
    for (const t of ['pedido_estados_historial', 'movimientos_cuenta', 'movimientos_stock']) await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    for (const h of hechos) {
      const corrimiento = `${h.dias} days`;
      await c.query("UPDATE pedidos SET creado_en = creado_en - $2::interval, fecha_entrega = (CURRENT_DATE - $2::interval)::date WHERE id = $1", [h.id, corrimiento]);
      await c.query('UPDATE pedido_estados_historial SET creado_en = creado_en - $2::interval WHERE pedido_id = $1', [h.id, corrimiento]);
      await c.query('UPDATE movimientos_cuenta SET creado_en = creado_en - $2::interval, fecha_vencimiento = fecha_vencimiento - $2::interval WHERE pedido_id = $1', [h.id, corrimiento]);
      await c.query('UPDATE movimientos_stock SET creado_en = creado_en - $2::interval WHERE pedido_id = $1', [h.id, corrimiento]);
    }
    for (const t of ['pedido_estados_historial', 'movimientos_cuenta', 'movimientos_stock']) await c.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
  });
  return hechos.length;
}

/**
 * BORRA TODO el contenido de la base (usuarios, distribuidoras, pedidos, facturas, auditoría…) y deja solo: el dueño
 * de SurtidoAPP (el que ya había, con su contraseña; si no había, el indicado), una distribuidora de ejemplo con pocos
 * productos y comercios, un vendedor y un repartidor. Es pensado para tener un entorno chico y fácil de probar.
 * Las llamadas deben confirmar antes de usarlo: no hay forma de deshacerlo (salvo un respaldo).
 */
export async function reiniciarConDemoMinima(databaseUrl: string, opciones: OpcionesDemoMinima): Promise<ResumenDemoMinima> {
  // 1) Se recuerda quién es el dueño para conservarlo (con su contraseña) después de vaciar todo.
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  let dueno: { nombre: string; email: string; password_hash: string } | null = null;
  try {
    try {
      const { rows } = await cliente.query<{ nombre: string; email: string; password_hash: string }>("SELECT nombre, email::text AS email, password_hash FROM usuarios WHERE rol = 'dueno' ORDER BY id LIMIT 1");
      dueno = rows[0] ?? null;
    } catch {
      dueno = null; // la base todavía no tenía tablas
    }
    if (!dueno && !opciones.dueno) throw new Error('No hay un dueño de la plataforma para conservar: indicá nombre, email y contraseña del dueño.');
    // 2) Se vacía todo.
    await cliente.query('DROP SCHEMA public CASCADE');
    await cliente.query('CREATE SCHEMA public');
  } finally {
    await cliente.end();
  }

  // 3) Estructura nueva, dueño, y la distribuidora mínima.
  await migrar(databaseUrl);
  const pool = crearPool(databaseUrl);
  try {
    const nombreDueno = dueno?.nombre ?? opciones.dueno!.nombre;
    const emailDueno = dueno?.email ?? opciones.dueno!.email;
    const creado = await asegurarPlataforma(pool, { nombre: nombreDueno, email: emailDueno, password: opciones.dueno?.password ?? 'temporal-que-se-reemplaza' });
    const hashDueno = dueno?.password_hash ?? (await hashearPassword(opciones.dueno!.password));
    await pool.query("UPDATE usuarios SET password_hash = $1, debe_cambiar_password = FALSE WHERE rol = 'dueno'", [hashDueno]);
    if (!creado.duenoCreado) throw new Error('No se pudo crear el dueño de la plataforma.');

    const resumen: ResumenDemoMinima = { dueno: emailDueno, distribuidora: '', usuarios: [], productos: 0, comercios: 0, ventas: 0 };
    const hash = await hashearPassword(opciones.password);
    await enTransaccion(pool, (c) => cargarDistribuidora(c, hash, resumen));
    resumen.ventas = await cargarVentas(pool);
    return resumen;
  } finally {
    await pool.end();
  }
}

/** Marca de que un reinicio pedido por variable de entorno ya se hizo (para que no se repita en cada arranque). */
export async function reinicioYaHecho(databaseUrl: string, id: string): Promise<boolean> {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    const { rows } = await cliente.query("SELECT to_regclass('public.reinicios_demo') AS tabla");
    if (!rows[0]?.tabla) return false;
    const { rowCount } = await cliente.query('SELECT 1 FROM reinicios_demo WHERE id = $1', [id]);
    return Boolean(rowCount);
  } finally {
    await cliente.end();
  }
}

export async function registrarReinicio(databaseUrl: string, id: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    await cliente.query('CREATE TABLE IF NOT EXISTS reinicios_demo (id TEXT PRIMARY KEY, hecho_en TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    await cliente.query('INSERT INTO reinicios_demo (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  } finally {
    await cliente.end();
  }
}
