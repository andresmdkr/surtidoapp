import { ServicioGestionPedidos } from '../../modulos/pedidos/gestion.servicio.js';
import { ServicioPedidos } from '../../modulos/pedidos/pedidos.servicio.js';
import { hashearPassword } from '../../seguridad/contrasenas.js';
import type { Rol } from '../../seguridad/permisos.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { crearPool, type Pool } from '../pool.js';

interface ComercioEjemplo {
  nombre: string;
  direccion: string;
  zona: 'Capital · Centro' | 'Zona Sur';
  /** null = comercio sin ubicar (para ver el aviso). */
  punto: { lat: number; lng: number } | null;
  limite: number;
  contacto: string;
}

/** Comercios de ejemplo repartidos por San Juan (coordenadas aproximadas). El depósito está al oeste del centro. */
const COMERCIOS: ComercioEjemplo[] = [
  { nombre: 'Kiosco El Centro', direccion: 'Rivadavia 120 Este, San Juan', zona: 'Capital · Centro', punto: { lat: -31.5368, lng: -68.5338 }, limite: 400000, contacto: 'Nora Ledesma' },
  { nombre: 'Almacén Los Pinos', direccion: 'Laprida 1120 Oeste, San Juan', zona: 'Capital · Centro', punto: { lat: -31.54, lng: -68.56 }, limite: 600000, contacto: 'Ricardo Pinto' },
  { nombre: 'Despensa Doña Rosa', direccion: 'General Paz 640 Este, San Juan', zona: 'Capital · Centro', punto: { lat: -31.532, lng: -68.526 }, limite: 300000, contacto: 'Rosa Maturano' },
  { nombre: 'Maxikiosco Las Heras', direccion: 'Av. Libertador 1450 Oeste, San Juan', zona: 'Capital · Centro', punto: { lat: -31.529, lng: -68.575 }, limite: 500000, contacto: 'Facundo Las Heras' },
  { nombre: 'Kiosco Rawson', direccion: 'Av. Rawson 2210, San Juan', zona: 'Zona Sur', punto: { lat: -31.576, lng: -68.529 }, limite: 350000, contacto: 'Silvia Quiroga' },
  { nombre: 'Autoservicio Santa Lucía', direccion: 'Av. San Martín 3400 Este, San Juan', zona: 'Zona Sur', punto: { lat: -31.539, lng: -68.494 }, limite: 450000, contacto: 'Gustavo Ortiz' },
  { nombre: 'Kiosco Chimbas', direccion: 'Av. Benavídez 2500, Chimbas', zona: 'Zona Sur', punto: { lat: -31.496, lng: -68.533 }, limite: 250000, contacto: 'Hugo Tejada' },
  { nombre: 'Kiosco Sin Ubicar', direccion: 'Calle Nueva 123, San Juan', zona: 'Zona Sur', punto: null, limite: 200000, contacto: 'Julia Páez' },
  { nombre: 'Kiosco Solo Contado', direccion: 'Mendoza 215 Sur, San Juan', zona: 'Capital · Centro', punto: { lat: -31.543, lng: -68.537 }, limite: 0, contacto: 'Tito Cuello' },
];

const slug = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');

export interface ResumenEjemplos {
  comercios: number;
  pedidos: Record<string, number>;
}

async function actorDe(pool: Pool, email: string): Promise<UsuarioAutenticado> {
  const { rows } = await pool.query<{ id: number; distribuidora_id: number; comercio_id: number | null; rol: Rol }>('SELECT id, distribuidora_id, comercio_id, rol FROM usuarios WHERE email = $1', [email]);
  const u = rows[0];
  if (!u) throw new Error(`No existe el usuario ${email}: cargá antes la demostración (npm run db:demo-minima -- --confirmar).`);
  return { id: u.id, distribuidoraId: u.distribuidora_id, comercioId: u.comercio_id, rol: u.rol, debeCambiarPassword: false };
}

/**
 * SUMA (no borra nada) comercios y pedidos de ejemplo en distintos estados, para ver cómo se ve el reparto: varios
 * pedidos preparados para hoy repartidos por la ciudad, uno atrasado, uno de un comercio sin ubicar, y otros pendientes,
 * en revisión, confirmados y ya entregados. Hace falta la demostración (usuarios admin@ y repartidor@marquez.test).
 */
export async function cargarEjemplosDeReparto(databaseUrl: string, password: string): Promise<ResumenEjemplos> {
  const pool = crearPool(databaseUrl);
  try {
    const admin = await actorDe(pool, 'admin@marquez.test');
    const hash = await hashearPassword(password);
    const zonas = new Map((await pool.query<{ id: number; nombre: string }>('SELECT id, nombre FROM zonas WHERE distribuidora_id = $1', [admin.distribuidoraId])).rows.map((z) => [z.nombre, z.id]));
    const productos = (await pool.query<{ id: number; codigo: string }>('SELECT id, codigo FROM productos WHERE distribuidora_id = $1 AND activo ORDER BY id', [admin.distribuidoraId])).rows;
    if (productos.length === 0) throw new Error('No hay productos: cargá antes la demostración.');
    const producto = (codigo: string): number => productos.find((p) => p.codigo === codigo)?.id ?? productos[0]!.id;

    // Comercios y sus usuarios (si ya existen por nombre, se reutilizan).
    for (const co of COMERCIOS) {
      const email = `${slug(co.nombre)}@example.com`;
      const existente = await pool.query<{ id: number }>('SELECT id FROM comercios WHERE distribuidora_id = $1 AND nombre = $2', [admin.distribuidoraId, co.nombre]);
      if (existente.rows[0]) continue;
      const { rows } = await pool.query<{ id: number }>(
        `INSERT INTO comercios (distribuidora_id, zona_id, nombre, razon_social, condicion_iva, direccion, telefono, email, contacto, limite_credito, latitud, longitud, ubicacion_origen)
         VALUES ($1, $2, $3, $4, 'consumidor_final', $5, '264 4000-000', $6, $7, $8, $9, $10, $11) RETURNING id`,
        [admin.distribuidoraId, zonas.get(co.zona) ?? null, co.nombre, co.contacto, co.direccion, email, co.contacto, co.limite.toFixed(2), co.punto?.lat ?? null, co.punto?.lng ?? null, co.punto ? 'automatica' : null],
      );
      await pool.query(
        `INSERT INTO usuarios (distribuidora_id, comercio_id, nombre, email, password_hash, rol, debe_cambiar_password) VALUES ($1, $2, $3, $4, $5, 'comercio', FALSE)`,
        [admin.distribuidoraId, rows[0]!.id, co.contacto, email, hash],
      );
    }

    const pedidos = new ServicioPedidos(pool);
    const gestion = new ServicioGestionPedidos(pool, pedidos);
    const resumen: Record<string, number> = {};

    /** Crea un pedido del comercio y lo lleva hasta el estado pedido. `dias` corre la fecha de entrega (-1 = ayer). */
    async function pedir(nombre: string, lineas: [string, number][], hasta: 'pendiente' | 'confirmado' | 'preparado' | 'entregado', dias = 0): Promise<void> {
      const co = COMERCIOS.find((c) => c.nombre === nombre)!;
      const comercio = await actorDe(pool, `${slug(co.nombre)}@example.com`);
      const { pedido } = await pedidos.crear(comercio, { lineas: lineas.map(([codigo, cantidad]) => ({ productoId: producto(codigo), cantidad })) }, null);
      let estado = 'pendiente';
      if (hasta !== 'pendiente') {
        const r = await gestion.confirmar(admin, pedido.id, {}, null);
        estado = r.confirmado ? 'confirmado' : 'revisar';
      }
      if (estado === 'confirmado' && (hasta === 'preparado' || hasta === 'entregado')) {
        await gestion.preparar(admin, pedido.id, null);
        estado = 'preparado';
      }
      if (estado === 'preparado' && hasta === 'entregado') {
        await gestion.entregar(admin, pedido.id, null);
        estado = 'entregado';
      }
      await pool.query("UPDATE pedidos SET fecha_entrega = (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $2::int WHERE id = $1", [pedido.id, dias]);
      resumen[estado] = (resumen[estado] ?? 0) + 1;
    }

    // Para repartir hoy: siete pedidos preparados repartidos por la ciudad.
    await pedir('Kiosco El Centro', [['COC-001', 1], ['AGU-001', 1]], 'preparado');
    await pedir('Almacén Los Pinos', [['YER-001', 1], ['AZU-001', 1]], 'preparado');
    await pedir('Despensa Doña Rosa', [['FID-001', 2]], 'preparado');
    await pedir('Maxikiosco Las Heras', [['GAL-001', 1], ['CHI-001', 2]], 'preparado');
    await pedir('Kiosco Rawson', [['COC-001', 2]], 'preparado');
    await pedir('Autoservicio Santa Lucía', [['AZU-001', 2], ['AGU-001', 1]], 'preparado');
    await pedir('Kiosco Chimbas', [['CHI-001', 3]], 'preparado');
    // Casos particulares.
    await pedir('Kiosco Sin Ubicar', [['AGU-001', 1]], 'preparado'); // sin ubicación en el mapa
    await pedir('Kiosco Rawson', [['AGU-001', 1]], 'preparado', -1); // atrasado (era de ayer)
    await pedir('Kiosco Solo Contado', [['GAL-001', 1]], 'confirmado'); // sin crédito: queda en revisión
    await pedir('Kiosco El Centro', [['FID-001', 1]], 'entregado'); // ya entregado hoy (se ve en verde)
    // Otros estados del circuito.
    await pedir('Despensa Doña Rosa', [['AZU-001', 1]], 'pendiente');
    await pedir('Maxikiosco Las Heras', [['AGU-001', 2]], 'confirmado');

    return { comercios: COMERCIOS.length, pedidos: resumen };
  } finally {
    await pool.end();
  }
}
