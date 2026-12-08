import argon2 from 'argon2';
import { armarCuit } from '../../dominio/cuit.js';
import { proximaFechaDeEntrega } from '../../dominio/entregas.js';
import { calcularLinea, centavosAPesos } from '../../dominio/iva.js';
import { enTransaccion, type Cliente, type Pool } from '../pool.js';
import { CATEGORIAS, construirCatalogo, type ProductoSemilla } from './catalogo.js';
import { COMERCIOS, DEPOSITO_DE_EJEMPLO, ubicacionDeEjemplo, ZONAS, type ComercioSemilla } from './comercios.js';
import {
  diaIso,
  diferenciaDias,
  hoyArgentina,
  momento,
  sumarDias,
} from './fechas.js';
import { crearPrng, type Prng } from './prng.js';

export const CREDENCIALES_DE_DESARROLLO = {
  password: 'Marquez2026!',
  admin: 'admin@marquez.test',
  comercio: 'kiosco.don.pepe@example.com',
} as const;

const PLAZO_PAGO_DIAS = 7;
const DIAS_DE_HISTORIA = 330;
const HORA_MS = 3_600_000;
const MINUTO_MS = 60_000;
const DIA_MS = 86_400_000;

export interface OpcionesSemilla {
  /** Momento de referencia ("ahora"). Por defecto, la hora actual. */
  ahora?: Date;
  semilla?: number;
  /** Días de historia a generar (por defecto casi un año). Las pruebas usan menos para ir más rápido. */
  diasDeHistoria?: number;
  /** Contraseña de todos los usuarios de ejemplo. Por defecto, la de desarrollo (nunca usarla en un servidor público). */
  password?: string;
}

export type ResumenSemilla = Record<string, number>;

type Estado = 'pendiente' | 'revisar' | 'confirmado' | 'preparado' | 'entregado' | 'cancelado';
type Motivo = 'sin_stock' | 'limite_credito' | 'precio_desactualizado' | 'deuda_vencida' | 'otro';

interface LineaSim {
  producto: number; // índice en el catálogo
  cantidad: number;
  precioCent: number;
}

interface IncidenciaSim {
  motivo: Motivo;
  detalle: string;
  linea: number | null; // índice de línea dentro del pedido
  cantidadFaltante: number | null;
  montoCent: number;
  resuelta: boolean;
  ts: Date;
}

interface PedidoSim {
  comercio: number;
  creado: Date;
  fechaEntrega: string;
  estado: Estado;
  lineas: LineaSim[];
  pasos: { estado: Estado; ts: Date }[];
  incidencias: IncidenciaSim[];
  entregadoTs: Date | null;
  observaciones: string | null;
  // Se completan al calcular importes e insertar
  neto: number;
  iva: number;
  total: number;
  id: number;
}

function g<T>(lista: readonly T[], indice: number): T {
  const valor = lista[indice];
  if (valor === undefined) throw new Error(`Índice fuera de rango: ${indice}`);
  return valor;
}

const pesos = (centavos: number): string => centavosAPesos(centavos);
const enMiles = (centavos: number): string => `$${Math.round(centavos / 100).toLocaleString('es-AR')}`;

function slug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');
}

type Columna = readonly [nombre: string, tipo: string];

/** Inserta muchas filas con una sola consulta (unnest). Devuelve los ids en el orden de las filas. */
async function insertar(
  cliente: Cliente,
  tabla: string,
  columnas: readonly Columna[],
  filas: readonly (readonly unknown[])[],
  devolverIds = false,
): Promise<number[]> {
  if (filas.length === 0) return [];
  const nombres = columnas.map((c) => c[0]).join(', ');
  const parametros = columnas.map((_, i) => filas.map((f) => f[i] ?? null));
  const marcadores = columnas.map((c, i) => `$${i + 1}::${c[1]}[]`).join(', ');
  const sql =
    `INSERT INTO ${tabla} (${nombres}) SELECT ${nombres} ` +
    `FROM unnest(${marcadores}) WITH ORDINALITY AS t(${nombres}, ord) ORDER BY ord` +
    (devolverIds ? ' RETURNING id' : '');
  const resultado = await cliente.query(sql, parametros);
  return devolverIds ? resultado.rows.map((r) => Number(r.id)).sort((a, b) => a - b) : [];
}

/** Precio con IVA de un producto en una fecha: sube un 3 % por mes hasta llegar al precio actual. */
function precioEn(producto: ProductoSemilla, fecha: string, hoy: string): number {
  const mesesAtras =
    (Number(hoy.slice(0, 4)) - Number(fecha.slice(0, 4))) * 12 +
    (Number(hoy.slice(5, 7)) - Number(fecha.slice(5, 7)));
  const pesosEnFecha = producto.precio / Math.pow(1.03, Math.max(0, mesesAtras));
  return Math.max(100, Math.round(pesosEnFecha / 100) * 100) * 100;
}

const ESTACIONALIDAD = [0, 1.05, 0.9, 1, 1, 0.95, 1, 1.05, 1, 1, 1.05, 1.1, 1.25];

function cantidadPara(prng: Prng, precio: number): number {
  if (precio > 40000) return prng.entero(1, 2);
  if (precio > 15000) return prng.entero(1, 3);
  return prng.entero(1, 5);
}

export async function sembrar(pool: Pool, opciones: OpcionesSemilla = {}): Promise<ResumenSemilla> {
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyArgentina(ahora);
  const prng = crearPrng(opciones.semilla ?? 2026);
  const hash = await argon2.hash(opciones.password ?? CREDENCIALES_DE_DESARROLLO.password, { type: argon2.argon2id });
  const catalogo = construirCatalogo();
  const diasDeHistoria = opciones.diasDeHistoria ?? DIAS_DE_HISTORIA;
  const inicio = sumarDias(hoy, -diasDeHistoria);

  return enTransaccion(pool, async (c) => {
    const existente = await c.query('SELECT 1 FROM distribuidoras WHERE NOT es_plataforma LIMIT 1');
    if (existente.rowCount) {
      throw new Error('La base ya tiene datos. Usá `npm run db:reset` para empezar de cero.');
    }

    // ---------------------------------------------------------------- distribuidora y zonas
    let cuitDistribuidora: string | null = null;
    for (let doc = 71234567; !cuitDistribuidora; doc++) cuitDistribuidora = armarCuit('30', doc);
    const { rows: filasDist } = await c.query(
      `INSERT INTO distribuidoras
         (nombre, razon_social, cuit, condicion_iva, domicilio, inicio_actividades, punto_venta, plazo_pago_dias, latitud, longitud)
       VALUES ('Distribuidora Marquez', 'Marquez Distribuciones S.R.L.', $1, 'responsable_inscripto',
               'Av. Ignacio de la Roza 1250 Oeste, San Juan', '2012-03-01', 1, $2, $3, $4)
       RETURNING id`,
      [cuitDistribuidora, PLAZO_PAGO_DIAS, DEPOSITO_DE_EJEMPLO.latitud, DEPOSITO_DE_EJEMPLO.longitud],
    );
    const distribuidoraId = Number(filasDist[0].id);

    const zonaIds = new Map<string, number>();
    for (const zona of ZONAS) {
      const { rows } = await c.query(
        'INSERT INTO zonas (distribuidora_id, nombre, dias_entrega) VALUES ($1, $2, $3) RETURNING id',
        [distribuidoraId, zona.nombre, zona.diasEntrega],
      );
      zonaIds.set(zona.nombre, Number(rows[0].id));
    }

    // ---------------------------------------------------------------- categorías y productos
    const categoriaIds = await insertar(
      c,
      'categorias',
      [['distribuidora_id', 'integer'], ['nombre', 'text']],
      CATEGORIAS.map((nombre) => [distribuidoraId, nombre]),
      true,
    );
    const categoriaId = new Map<string, number>(CATEGORIAS.map((nombre, i) => [nombre, g(categoriaIds, i)]));
    const inicioMes = `${hoy.slice(0, 8)}01`;
    const productoIds = await insertar(
      c,
      'productos',
      [
        ['distribuidora_id', 'integer'], ['categoria_id', 'integer'], ['codigo', 'text'],
        ['nombre', 'text'], ['unidad_venta', 'text'], ['unidades_por_bulto', 'integer'],
        ['precio', 'numeric'], ['alicuota_iva', 'numeric'], ['stock_minimo', 'integer'],
        ['precio_actualizado_en', 'timestamptz'],
      ],
      catalogo.map((p) => [
        distribuidoraId, categoriaId.get(p.categoria), p.codigo, p.nombre, p.unidadVenta,
        p.unidadesPorBulto, p.precio.toFixed(2), p.alicuotaIva.toFixed(2), p.stockMinimo,
        momento(inicioMes, 8),
      ]),
      true,
    );

    // ---------------------------------------------------------------- comercios y usuarios
    const altaComercio = (i: number): string =>
      i >= COMERCIOS.length - 3 ? sumarDias(hoy, -(60 + i * 12)) : sumarDias(inicio, -20);
    const documentosUsados = new Set<number>();
    const cuitDe = (comercio: ComercioSemilla): string | null => {
      if (comercio.condicionIva === 'consumidor_final') return null;
      const prefijos = comercio.condicionIva === 'monotributo' ? (['20', '27'] as const) : (['30'] as const);
      for (;;) {
        const doc = prng.entero(10_000_000, 44_999_999);
        if (documentosUsados.has(doc)) continue;
        const cuit = armarCuit(prng.elegir(prefijos), doc);
        if (cuit) {
          documentosUsados.add(doc);
          return cuit;
        }
      }
    };
    const comercioIds = await insertar(
      c,
      'comercios',
      [
        ['distribuidora_id', 'integer'], ['zona_id', 'integer'], ['nombre', 'text'],
        ['razon_social', 'text'], ['cuit', 'text'], ['condicion_iva', 'text'], ['direccion', 'text'],
        ['telefono', 'text'], ['email', 'text'], ['contacto', 'text'], ['limite_credito', 'numeric'],
        ['creado_en', 'timestamptz'], ['latitud', 'numeric'], ['longitud', 'numeric'], ['ubicacion_origen', 'text'],
      ],
      COMERCIOS.map((co, i) => [
        distribuidoraId, zonaIds.get(co.zona), co.nombre,
        co.condicionIva === 'responsable_inscripto' ? `${co.nombre} S.R.L.` : co.contacto,
        cuitDe(co), co.condicionIva, `${co.direccion}, San Juan`,
        `264 4${prng.entero(100, 999)}-${prng.entero(1000, 9999)}`, `${slug(co.nombre)}@example.com`,
        co.contacto, co.limiteCredito === null ? null : co.limiteCredito.toFixed(2), momento(altaComercio(i), 9),
        ubicacionDeEjemplo(co.zona, i).latitud, ubicacionDeEjemplo(co.zona, i).longitud, 'automatica',
      ]),
      true,
    );

    const usuariosInternos: [string, string, string][] = [
      ['Martín Rojas', CREDENCIALES_DE_DESARROLLO.admin, 'admin'],
      ['Lucía Fernández', 'vendedor@marquez.test', 'vendedor'],
      ['Carolina Ibarra', 'administrativo@marquez.test', 'administrativo'],
      ['Sergio Navarro', 'deposito@marquez.test', 'deposito'],
      ['Diego Aguirre', 'repartidor@marquez.test', 'repartidor'],
    ];
    const usuariosComercio: { comercio: number; nombre: string; email: string }[] = COMERCIOS.map((co, i) => ({
      comercio: i, nombre: co.contacto, email: `${slug(co.nombre)}@example.com`,
    }));
    usuariosComercio.push(
      { comercio: 0, nombre: 'Carla Ferreyra', email: 'empleado.don.pepe@example.com' },
      { comercio: 6, nombre: 'Bruno Las Heras', email: 'empleado.las.heras@example.com' },
    );
    const todosLosUsuarios = [
      ...usuariosInternos.map(([nombre, email, rol]) => ({ nombre, email, rol, comercio: null as number | null })),
      ...usuariosComercio.map((u) => ({ nombre: u.nombre, email: u.email, rol: 'comercio', comercio: u.comercio })),
    ];
    const usuarioIds = await insertar(
      c,
      'usuarios',
      [
        ['distribuidora_id', 'integer'], ['comercio_id', 'integer'], ['nombre', 'text'],
        ['email', 'text'], ['password_hash', 'text'], ['rol', 'text'],
      ],
      todosLosUsuarios.map((u) => [
        distribuidoraId, u.comercio === null ? null : g(comercioIds, u.comercio), u.nombre, u.email, hash, u.rol,
      ]),
      true,
    );
    const adminId = g(usuarioIds, 0);
    const repartidorId = g(usuarioIds, 2);
    const usuarioDeComercio = COMERCIOS.map((_, i) => g(usuarioIds, 3 + i)); // el primer usuario de cada comercio

    // ---------------------------------------------------------------- simulación de pedidos
    const favoritos = COMERCIOS.map(() => {
      const elegidos = new Set<number>();
      const pesosPopularidad = catalogo.map((p) => p.popularidad);
      const indices = catalogo.map((_, i) => i);
      while (elegidos.size < 14) elegidos.add(prng.elegirPonderado(indices, pesosPopularidad));
      return [...elegidos];
    });

    const pedidos: PedidoSim[] = [];
    for (let dia = inicio; dia <= hoy; dia = sumarDias(dia, 1)) {
      if (diaIso(dia) === 7) continue;
      const crecimiento = 0.75 + 0.4 * (diferenciaDias(inicio, dia) / diasDeHistoria);
      const estacional = g(ESTACIONALIDAD, Number(dia.slice(5, 7)));
      COMERCIOS.forEach((comercio, i) => {
        if (dia < altaComercio(i)) return;
        if (!prng.probabilidad((comercio.frecuencia / 6) * crecimiento * estacional)) return;

        const zona = ZONAS.find((z) => z.nombre === comercio.zona)!;
        const creado = momento(dia, prng.entero(7, 20), prng.entero(0, 59));
        if (creado > ahora) return;
        const fechaEntrega = proximaFechaDeEntrega(zona.diasEntrega, dia) ?? sumarDias(dia, 1);

        const cuantas = prng.entero(3, 7);
        const elegidos = new Set<number>();
        while (elegidos.size < cuantas) {
          elegidos.add(
            prng.probabilidad(0.75)
              ? prng.elegir(g(favoritos, i))
              : prng.elegirPonderado(catalogo.map((_, k) => k), catalogo.map((p) => p.popularidad)),
          );
        }
        const lineas: LineaSim[] = [...elegidos].map((k) => {
          const producto = g(catalogo, k);
          return { producto: k, cantidad: cantidadPara(prng, producto.precio), precioCent: precioEn(producto, dia, hoy) };
        });

        pedidos.push({
          comercio: i, creado, fechaEntrega, estado: 'pendiente', lineas,
          pasos: [], incidencias: [], entregadoTs: null,
          observaciones: prng.probabilidad(0.08)
            ? prng.elegir(['Entregar por la mañana', 'Llamar antes de llegar', 'Dejar con el encargado'])
            : null,
          neto: 0, iva: 0, total: 0, id: 0,
        });
      });
    }

    // Estado final según la fecha de entrega, y recorrido de estados con sus horarios.
    const limitarTs = (ts: Date, minimo: Date): Date => new Date(Math.min(Math.max(ts.getTime(), minimo.getTime()), ahora.getTime()));
    const registrarPasos = (p: PedidoSim, destinos: { estado: Estado; ts: Date }[]): void => {
      let ultimo = p.creado;
      p.pasos = [{ estado: 'pendiente', ts: p.creado }];
      for (const d of destinos) {
        const ts = limitarTs(d.ts, ultimo);
        p.pasos.push({ estado: d.estado, ts });
        ultimo = ts;
      }
    };
    const horasDespues = (desde: Date, min: number, max: number): Date =>
      new Date(desde.getTime() + prng.entero(min * 60, max * 60) * MINUTO_MS);

    for (const p of pedidos) {
      const confirmado = horasDespues(p.creado, 1, 5);
      const preparado = momento(sumarDias(p.fechaEntrega, -1), prng.entero(15, 18), prng.entero(0, 59));
      const entregado = momento(p.fechaEntrega, prng.entero(9, 17), prng.entero(0, 59));
      if (p.fechaEntrega < hoy) {
        if (prng.probabilidad(0.05)) {
          p.estado = 'cancelado';
          registrarPasos(p, [{ estado: 'cancelado', ts: horasDespues(p.creado, 2, 30) }]);
        } else {
          p.estado = 'entregado';
          registrarPasos(p, [
            { estado: 'confirmado', ts: confirmado }, { estado: 'preparado', ts: preparado },
            { estado: 'entregado', ts: entregado },
          ]);
          p.entregadoTs = g(p.pasos, 3).ts;
        }
      } else if (p.fechaEntrega === hoy) {
        const sorteo = prng.siguiente();
        if (sorteo < 0.3) {
          p.estado = 'entregado';
          registrarPasos(p, [
            { estado: 'confirmado', ts: confirmado }, { estado: 'preparado', ts: preparado },
            { estado: 'entregado', ts: entregado },
          ]);
          p.entregadoTs = g(p.pasos, 3).ts;
        } else if (sorteo < 0.8) {
          p.estado = 'preparado';
          registrarPasos(p, [{ estado: 'confirmado', ts: confirmado }, { estado: 'preparado', ts: preparado }]);
        } else {
          p.estado = 'confirmado';
          registrarPasos(p, [{ estado: 'confirmado', ts: confirmado }]);
        }
      } else {
        const estado = prng.elegirPonderado<Estado>(
          ['pendiente', 'revisar', 'confirmado', 'preparado'], [0.35, 0.15, 0.4, 0.1],
        );
        p.estado = estado;
        const pasos: { estado: Estado; ts: Date }[] = [];
        if (estado === 'revisar') pasos.push({ estado: 'revisar', ts: horasDespues(p.creado, 1, 3) });
        if (estado === 'confirmado' || estado === 'preparado') pasos.push({ estado: 'confirmado', ts: confirmado });
        if (estado === 'preparado') pasos.push({ estado: 'preparado', ts: horasDespues(confirmado, 1, 6) });
        registrarPasos(p, pasos);
      }
    }
    // Por si el sorteo dejó un pedido de hoy "entregado" antes de que exista su hora: se acomoda arriba.
    pedidos.sort((a, b) => a.creado.getTime() - b.creado.getTime());

    // ---------------------------------------------------------------- stock coherente
    interface MovimientoSim {
      producto: number; tipo: 'ingreso' | 'egreso_pedido' | 'ajuste'; cantidad: number;
      resultante: number; pedido: PedidoSim | null; ts: Date; motivo: string; usuario: number;
    }
    const movimientos: MovimientoSim[] = [];
    const stock = catalogo.map(() => 0);
    const reservado = catalogo.map(() => 0);
    const ultimoTs = catalogo.map(() => momento(sumarDias(inicio, -1), 8).getTime());

    catalogo.forEach((p, k) => {
      const cantidad = p.stockMinimo * 6 + prng.entero(0, p.stockMinimo * 4);
      stock[k] = cantidad;
      movimientos.push({
        producto: k, tipo: 'ingreso', cantidad, resultante: cantidad, pedido: null,
        ts: new Date(g(ultimoTs, k)), motivo: 'Stock inicial', usuario: adminId,
      });
    });

    const entregados = pedidos
      .filter((p) => p.estado === 'entregado')
      .sort((a, b) => a.entregadoTs!.getTime() - b.entregadoTs!.getTime());
    for (const pedido of entregados) {
      for (const linea of pedido.lineas) {
        const k = linea.producto;
        const producto = g(catalogo, k);
        if (g(stock, k) < linea.cantidad) {
          const reponer = linea.cantidad + producto.stockMinimo * 4 + prng.entero(0, producto.stockMinimo * 3);
          const ts = Math.max(g(ultimoTs, k) + 1000, pedido.entregadoTs!.getTime() - HORA_MS);
          stock[k] = g(stock, k) + reponer;
          ultimoTs[k] = ts;
          movimientos.push({
            producto: k, tipo: 'ingreso', cantidad: reponer, resultante: g(stock, k), pedido: null,
            ts: new Date(ts), motivo: 'Reposición de proveedor', usuario: adminId,
          });
        }
        const ts = Math.max(g(ultimoTs, k) + 1000, pedido.entregadoTs!.getTime());
        stock[k] = g(stock, k) - linea.cantidad;
        ultimoTs[k] = ts;
        movimientos.push({
          producto: k, tipo: 'egreso_pedido', cantidad: -linea.cantidad, resultante: g(stock, k),
          pedido, ts: new Date(ts), motivo: 'Entrega de pedido', usuario: repartidorId,
        });
      }
    }

    // Faltantes de mercadería: algunos productos de alta rotación quedan por debajo del mínimo.
    const rotacionAlta = catalogo
      .map((p, k) => ({ p, k }))
      .filter(({ p }) => p.popularidad >= 4 && (p.categoria === 'Yerbas e infusiones' || p.categoria === 'Cigarrillos y tabaco'));
    const paraAjustar = prng.mezclar(rotacionAlta).slice(0, 5).map(({ k }) => k);
    prng.mezclar(catalogo.map((_, k) => k)).slice(0, 3).forEach((k) => paraAjustar.push(k));
    paraAjustar.forEach((k, orden) => {
      const objetivo = orden < 2 ? prng.entero(0, 2) : Math.max(0, g(catalogo, k).stockMinimo - prng.entero(1, 4));
      if (g(stock, k) <= objetivo) return;
      // Siempre después del último movimiento del producto: si una entrega quedó pegada a «ahora» (por ejemplo, pasada la
      // medianoche), el ajuste no puede quedar ordenado antes que ella.
      const ts = Math.max(g(ultimoTs, k) + 1000, Math.min(Math.max(g(ultimoTs, k) + MINUTO_MS, ahora.getTime() - 6 * HORA_MS), ahora.getTime()));
      movimientos.push({
        producto: k, tipo: 'ajuste', cantidad: objetivo - g(stock, k), resultante: objetivo, pedido: null,
        ts: new Date(ts), motivo: 'Ajuste por inventario físico', usuario: adminId,
      });
      stock[k] = objetivo;
      ultimoTs[k] = ts;
    });

    // ---------------------------------------------------------------- pedidos abiertos: reservas e incidencias
    const nombreDe = (k: number): string => g(catalogo, k).nombre;
    for (const pedido of pedidos) {
      if (pedido.estado === 'confirmado' || pedido.estado === 'preparado') {
        const faltantes = pedido.lineas
          .map((l, i) => ({ l, i, disponible: g(stock, l.producto) - g(reservado, l.producto) }))
          .filter(({ l, disponible }) => disponible < l.cantidad);
        if (faltantes.length > 0) {
          // No se puede confirmar: el pedido pasa a "revisar" por falta de stock.
          pedido.estado = 'revisar';
          const tsRevisar = limitarTs(horasDespues(pedido.creado, 1, 3), pedido.creado);
          pedido.pasos = [{ estado: 'pendiente', ts: pedido.creado }, { estado: 'revisar', ts: tsRevisar }];
          for (const { l, i, disponible } of faltantes) {
            const faltante = l.cantidad - Math.max(0, disponible);
            pedido.incidencias.push({
              motivo: 'sin_stock', linea: i, cantidadFaltante: faltante, resuelta: false, ts: tsRevisar,
              detalle: `Stock insuficiente de ${nombreDe(l.producto)}: pidió ${l.cantidad} y hay ${Math.max(0, disponible)}.`,
              montoCent: faltante * l.precioCent,
            });
          }
        } else {
          for (const l of pedido.lineas) reservado[l.producto] = g(reservado, l.producto) + l.cantidad;
        }
      }
    }

    // Para poder probar la pantalla de entregas siempre queda al menos un pedido preparado (según el día, el sorteo puede
    // no dejar ninguno): se prepara un pedido ya confirmado, que ya tiene su stock reservado.
    if (!pedidos.some((p) => p.estado === 'preparado')) {
      const candidato = pedidos.find((p) => p.estado === 'confirmado');
      if (candidato) {
        const confirmado = g(candidato.pasos, 1).ts;
        candidato.estado = 'preparado';
        registrarPasos(candidato, [{ estado: 'confirmado', ts: confirmado }, { estado: 'preparado', ts: horasDespues(confirmado, 1, 6) }]);
      }
    }

    // Pedidos en revisión que todavía no tienen motivo: crédito o precio desactualizado.
    for (const pedido of pedidos) {
      if (pedido.estado !== 'revisar' || pedido.incidencias.length > 0) continue;
      const comercio = g(COMERCIOS, pedido.comercio);
      const tsRevisar = g(pedido.pasos, 1).ts;
      const motivo: Motivo = comercio.limiteCredito !== null && prng.probabilidad(0.45) ? 'limite_credito' : 'precio_desactualizado';
      if (motivo === 'precio_desactualizado') {
        // El carrito se armó con el precio del mes anterior: la línea queda con el precio viejo.
        const indice = prng.entero(0, pedido.lineas.length - 1);
        const linea = g(pedido.lineas, indice);
        const vigente = Math.round(g(catalogo, linea.producto).precio) * 100;
        const viejo = precioEn(g(catalogo, linea.producto), sumarDias(hoy.slice(0, 8) + '01', -1), hoy);
        linea.precioCent = viejo;
        pedido.incidencias.push({
          motivo, linea: indice, cantidadFaltante: null, resuelta: false, ts: tsRevisar,
          detalle: `El precio de ${nombreDe(linea.producto)} cambió de ${enMiles(viejo)} a ${enMiles(vigente)} desde que el comercio armó el pedido.`,
          montoCent: Math.abs(vigente - viejo) * linea.cantidad,
        });
      } else {
        pedido.incidencias.push({
          motivo, linea: null, cantidadFaltante: null, resuelta: false, ts: tsRevisar,
          detalle: `El pedido, sumado al saldo pendiente, supera el límite de crédito de ${enMiles((comercio.limiteCredito ?? 0) * 100)}.`,
          montoCent: 0, // se completa con el total del pedido al calcular importes
        });
      }
    }

    // Importes de cada pedido (neto, IVA y total).
    for (const pedido of pedidos) {
      for (const l of pedido.lineas) {
        const calculo = calcularLinea(l.precioCent, l.cantidad, g(catalogo, l.producto).alicuotaIva);
        pedido.neto += calculo.subtotalNeto;
        pedido.iva += calculo.subtotalIva;
        pedido.total += calculo.subtotal;
      }
      for (const inc of pedido.incidencias) if (inc.motivo === 'limite_credito') inc.montoCent = pedido.total;
    }

    // Historial de incidencias ya resueltas: alimenta el reporte "por qué se pierden ventas".
    const categoriasClave = new Set(['Yerbas e infusiones', 'Cigarrillos y tabaco']);
    for (const pedido of pedidos) {
      const cancelado = pedido.estado === 'cancelado';
      if (!cancelado && !(pedido.estado === 'entregado' && prng.probabilidad(0.09))) continue;
      const candidatas = pedido.lineas
        .map((l, i) => ({ l, i }))
        .filter(({ l }) => categoriasClave.has(g(catalogo, l.producto).categoria));
      const { l, i } = candidatas.length > 0 && prng.probabilidad(0.7)
        ? prng.elegir(candidatas)
        : { l: g(pedido.lineas, 0), i: 0 };
      const motivo = cancelado
        ? prng.elegirPonderado<Motivo>(['sin_stock', 'limite_credito', 'precio_desactualizado', 'deuda_vencida', 'otro'], [45, 20, 15, 10, 10])
        : prng.elegirPonderado<Motivo>(['sin_stock', 'precio_desactualizado'], [70, 30]);
      const ts = g(pedido.pasos, 1).ts;
      const faltante = Math.min(l.cantidad, prng.entero(1, 3));
      pedido.incidencias.push({
        motivo, linea: motivo === 'sin_stock' || motivo === 'precio_desactualizado' ? i : null,
        cantidadFaltante: motivo === 'sin_stock' ? faltante : null, resuelta: true,
        ts: new Date(ts.getTime() + HORA_MS),
        detalle: motivo === 'sin_stock'
          ? `Faltó stock de ${nombreDe(l.producto)} (${faltante} ${faltante === 1 ? 'unidad' : 'unidades'}).`
          : motivo === 'precio_desactualizado' ? `Precio desactualizado de ${nombreDe(l.producto)}.`
          : motivo === 'limite_credito' ? 'El comercio superaba su límite de crédito.'
          : motivo === 'deuda_vencida' ? 'El comercio tenía deuda vencida.'
          : 'Pedido cancelado a pedido del comercio.',
        montoCent: cancelado ? pedido.total : motivo === 'sin_stock' ? faltante * l.precioCent : Math.round(l.precioCent * l.cantidad * 0.03),
      });
    }

    // ---------------------------------------------------------------- insertar pedidos y relacionados
    const idsPedidos = await insertar(
      c,
      'pedidos',
      [
        ['distribuidora_id', 'integer'], ['comercio_id', 'integer'], ['usuario_id', 'integer'],
        ['estado', 'text'], ['fecha_entrega', 'date'], ['subtotal_neto', 'numeric'], ['total_iva', 'numeric'],
        ['total', 'numeric'], ['observaciones', 'text'], ['creado_en', 'timestamptz'], ['actualizado_en', 'timestamptz'],
      ],
      pedidos.map((p) => [
        distribuidoraId, g(comercioIds, p.comercio), g(usuarioDeComercio, p.comercio), p.estado, p.fechaEntrega,
        pesos(p.neto), pesos(p.iva), pesos(p.total), p.observaciones, p.creado, g(p.pasos, p.pasos.length - 1).ts,
      ]),
      true,
    );
    pedidos.forEach((p, i) => { p.id = g(idsPedidos, i); });

    const filasDetalle: unknown[][] = [];
    const posicionDetalle = new Map<PedidoSim, number>(); // primera fila de detalle de cada pedido
    for (const p of pedidos) {
      posicionDetalle.set(p, filasDetalle.length);
      for (const l of p.lineas) {
        const producto = g(catalogo, l.producto);
        const calculo = calcularLinea(l.precioCent, l.cantidad, producto.alicuotaIva);
        filasDetalle.push([
          distribuidoraId, p.id, g(productoIds, l.producto), l.cantidad, pesos(l.precioCent),
          producto.alicuotaIva.toFixed(2), calculo.precioUnitarioNeto, pesos(calculo.subtotalNeto),
          pesos(calculo.subtotalIva), pesos(calculo.subtotal),
        ]);
      }
    }
    const idsDetalle = await insertar(
      c,
      'detalle_pedido',
      [
        ['distribuidora_id', 'integer'], ['pedido_id', 'integer'], ['producto_id', 'integer'],
        ['cantidad', 'integer'], ['precio_unitario', 'numeric'], ['alicuota_iva', 'numeric'],
        ['precio_unitario_neto', 'numeric'], ['subtotal_neto', 'numeric'], ['subtotal_iva', 'numeric'],
        ['subtotal', 'numeric'],
      ],
      filasDetalle,
      true,
    );

    const filasHistorial: unknown[][] = [];
    const filasIncidencias: unknown[][] = [];
    for (const p of pedidos) {
      p.pasos.forEach((paso, i) => {
        filasHistorial.push([
          distribuidoraId, p.id, i === 0 ? null : g(p.pasos, i - 1).estado, paso.estado,
          i === 0 ? g(usuarioDeComercio, p.comercio) : adminId,
          i === 0 ? 'Pedido enviado por el comercio' : null, paso.ts,
        ]);
      });
      for (const inc of p.incidencias) {
        filasIncidencias.push([
          distribuidoraId, p.id,
          inc.linea === null ? null : g(idsDetalle, posicionDetalle.get(p)! + inc.linea),
          inc.motivo, inc.detalle, inc.cantidadFaltante, pesos(inc.montoCent), inc.resuelta,
          inc.resuelta ? adminId : null, inc.resuelta ? inc.ts : null, inc.ts,
        ]);
      }
    }
    await insertar(
      c,
      'pedido_estados_historial',
      [
        ['distribuidora_id', 'integer'], ['pedido_id', 'integer'], ['estado_anterior', 'text'],
        ['estado_nuevo', 'text'], ['usuario_id', 'integer'], ['comentario', 'text'], ['creado_en', 'timestamptz'],
      ],
      filasHistorial,
    );
    await insertar(
      c,
      'pedido_incidencias',
      [
        ['distribuidora_id', 'integer'], ['pedido_id', 'integer'], ['detalle_pedido_id', 'integer'],
        ['motivo', 'text'], ['detalle', 'text'], ['cantidad_faltante', 'integer'], ['monto_afectado', 'numeric'],
        ['resuelta', 'boolean'], ['resuelta_por', 'integer'], ['resuelta_en', 'timestamptz'], ['creado_en', 'timestamptz'],
      ],
      filasIncidencias,
    );

    // Movimientos de stock (ya conocemos los ids de pedidos y productos).
    movimientos.sort((a, b) => a.ts.getTime() - b.ts.getTime());
    await insertar(
      c,
      'movimientos_stock',
      [
        ['distribuidora_id', 'integer'], ['producto_id', 'integer'], ['tipo', 'text'], ['cantidad', 'integer'],
        ['stock_resultante', 'integer'], ['pedido_id', 'integer'], ['usuario_id', 'integer'], ['motivo', 'text'],
        ['creado_en', 'timestamptz'],
      ],
      movimientos.map((m) => [
        distribuidoraId, g(productoIds, m.producto), m.tipo, m.cantidad, m.resultante,
        m.pedido ? m.pedido.id : null, m.usuario, m.motivo, m.ts,
      ]),
    );
    await c.query(
      `UPDATE productos p SET stock = v.stock, stock_reservado = v.reservado
       FROM unnest($1::int[], $2::int[], $3::int[]) AS v(id, stock, reservado) WHERE p.id = v.id`,
      [productoIds, stock, reservado],
    );

    // ---------------------------------------------------------------- cuenta corriente y cobranzas
    interface Deuda { pedido: PedidoSim; importe: number; restante: number; indice: number; vence: string; ts: Date }
    interface PagoSim { comercio: number; monto: number; medio: string; referencia: string; usuario: number; ts: Date; anulado: boolean }
    interface Aplicacion { pago: number; deuda: number; importe: number }
    const debitos: Deuda[] = [];
    const pagos: PagoSim[] = [];
    const aplicaciones: Aplicacion[] = [];

    COMERCIOS.forEach((comercio, i) => {
      const contado = comercio.limiteCredito === 0;
      const moroso = comercio.moroso === true;
      type Evento = { ts: Date; orden: number; tipo: 'entrega' | 'cobro_entrega' | 'transferencia'; pedido?: PedidoSim };
      const eventos: Evento[] = [];
      for (const p of entregados.filter((e) => e.comercio === i)) {
        const ts = p.entregadoTs!;
        eventos.push({ ts, orden: 0, tipo: 'entrega', pedido: p });
        if (contado || prng.probabilidad(moroso ? 0.12 : 0.75)) {
          eventos.push({ ts: new Date(ts.getTime() + 20 * MINUTO_MS), orden: 1, tipo: 'cobro_entrega', pedido: p });
        }
        if (!contado && !moroso && prng.probabilidad(0.35)) {
          const tsTransferencia = new Date(ts.getTime() + prng.entero(2, 6) * DIA_MS);
          if (tsTransferencia <= ahora) eventos.push({ ts: tsTransferencia, orden: 2, tipo: 'transferencia' });
        }
      }
      eventos.sort((a, b) => a.ts.getTime() - b.ts.getTime() || a.orden - b.orden);

      const pendientes: Deuda[] = [];
      for (const evento of eventos) {
        if (evento.tipo === 'entrega') {
          const p = evento.pedido!;
          const deuda: Deuda = {
            pedido: p, importe: p.total, restante: p.total, indice: debitos.length,
            vence: sumarDias(p.fechaEntrega, PLAZO_PAGO_DIAS), ts: evento.ts,
          };
          debitos.push(deuda);
          pendientes.push(deuda);
          continue;
        }
        // Cobro: en la entrega se cobra lo anterior (salvo comercios de contado); la transferencia, todo.
        const excluirUltima = evento.tipo === 'cobro_entrega' && !contado;
        const cobrables = excluirUltima ? pendientes.slice(0, -1) : pendientes;
        const total = cobrables.reduce((suma, d) => suma + d.restante, 0);
        if (total <= 0) continue;
        let monto = total;
        if (!contado && prng.probabilidad(0.12)) monto = Math.max(100_000, Math.floor((total * 0.6) / 100_000) * 100_000);
        monto = Math.min(monto, total);

        const medio = evento.tipo === 'transferencia'
          ? prng.elegirPonderado(['transferencia', 'mercado_pago'], [85, 15])
          : prng.elegirPonderado(['efectivo', 'transferencia', 'mercado_pago'], [65, 30, 5]);
        const referencia = medio === 'transferencia' ? `TRF-${prng.entero(10_000_000, 99_999_999)}`
          : medio === 'mercado_pago' ? `MP-${prng.entero(100_000_000, 999_999_999)}` : `Recibo ${pagos.length + 1}`;
        pagos.push({
          comercio: i, monto, medio, referencia, ts: evento.ts, anulado: false,
          usuario: evento.tipo === 'cobro_entrega' ? repartidorId : adminId,
        });

        let porAplicar = monto;
        for (const deuda of cobrables) {
          if (porAplicar <= 0) break;
          const aplicado = Math.min(deuda.restante, porAplicar);
          if (aplicado <= 0) continue;
          deuda.restante -= aplicado;
          porAplicar -= aplicado;
          aplicaciones.push({ pago: pagos.length - 1, deuda: deuda.indice, importe: aplicado });
        }
        for (let k = pendientes.length - 1; k >= 0; k--) if (g(pendientes, k).restante === 0) pendientes.splice(k, 1);
      }
    });

    // Dos pagos cargados por error y anulados (queda el rastro en el libro).
    const anulables = pagos
      .map((p, indice) => ({ p, indice }))
      .filter(({ p }) => !COMERCIOS[p.comercio]?.moroso && p.ts.getTime() < ahora.getTime() - 20 * DIA_MS && p.medio === 'efectivo');
    const anulados = prng.mezclar(anulables).slice(0, 2).map(({ indice }) => indice);
    for (const indice of anulados) g(pagos, indice).anulado = true;

    const idsDebitos = await insertar(
      c,
      'movimientos_cuenta',
      [
        ['distribuidora_id', 'integer'], ['comercio_id', 'integer'], ['tipo', 'text'], ['origen', 'text'],
        ['importe', 'numeric'], ['pedido_id', 'integer'], ['fecha_vencimiento', 'date'], ['concepto', 'text'],
        ['usuario_id', 'integer'], ['creado_en', 'timestamptz'],
      ],
      debitos.map((d) => [
        distribuidoraId, g(comercioIds, d.pedido.comercio), 'debito', 'pedido', pesos(d.importe), d.pedido.id,
        d.vence, 'Pedido entregado', repartidorId, d.ts,
      ]),
      true,
    );
    const idsPagos = await insertar(
      c,
      'pagos',
      [
        ['distribuidora_id', 'integer'], ['comercio_id', 'integer'], ['monto', 'numeric'], ['medio', 'text'],
        ['referencia', 'text'], ['usuario_id', 'integer'], ['anulado', 'boolean'], ['anulado_en', 'timestamptz'],
        ['anulado_por', 'integer'], ['motivo_anulacion', 'text'], ['creado_en', 'timestamptz'],
      ],
      pagos.map((p) => [
        distribuidoraId, g(comercioIds, p.comercio), pesos(p.monto), p.medio, p.referencia, p.usuario, p.anulado,
        p.anulado ? new Date(p.ts.getTime() + DIA_MS) : null, p.anulado ? adminId : null,
        p.anulado ? 'Pago cargado por error en el comercio equivocado' : null, p.ts,
      ]),
      true,
    );

    const movimientosDePago: unknown[][] = [];
    pagos.forEach((p, i) => {
      movimientosDePago.push([
        distribuidoraId, g(comercioIds, p.comercio), 'credito', 'pago', pesos(p.monto), g(idsPagos, i), null,
        `Pago ${p.medio.replace('_', ' ')}`, p.usuario, p.ts,
      ]);
      if (p.anulado) {
        movimientosDePago.push([
          distribuidoraId, g(comercioIds, p.comercio), 'debito', 'anulacion_pago', pesos(p.monto), g(idsPagos, i), null,
          'Anulación de pago', adminId, new Date(p.ts.getTime() + DIA_MS),
        ]);
      }
    });
    await insertar(
      c,
      'movimientos_cuenta',
      [
        ['distribuidora_id', 'integer'], ['comercio_id', 'integer'], ['tipo', 'text'], ['origen', 'text'],
        ['importe', 'numeric'], ['pago_id', 'integer'], ['fecha_vencimiento', 'date'], ['concepto', 'text'],
        ['usuario_id', 'integer'], ['creado_en', 'timestamptz'],
      ],
      movimientosDePago,
    );
    await insertar(
      c,
      'pago_aplicaciones',
      [['pago_id', 'integer'], ['movimiento_id', 'integer'], ['importe', 'numeric']],
      aplicaciones.map((a) => [g(idsPagos, a.pago), g(idsDebitos, a.deuda), pesos(a.importe)]),
    );

    // ---------------------------------------------------------------- notificaciones de ejemplo
    const abiertas = pedidos.filter((p) => p.estado === 'pendiente').slice(-3);
    const bajoMinimo = catalogo
      .map((p, k) => ({ p, k }))
      .filter(({ p, k }) => g(stock, k) <= p.stockMinimo)
      .slice(0, 2);
    const notificaciones: unknown[][] = [
      ...abiertas.map((p) => [
        adminId, 'pedido_nuevo', `Pedido nuevo de ${g(COMERCIOS, p.comercio).nombre}`,
        `Total ${enMiles(p.total)}`, `/pedidos/${p.id}`, false, p.creado,
      ]),
      ...bajoMinimo.map(({ p, k }) => [
        adminId, 'stock_bajo', `Stock bajo: ${p.nombre}`,
        `Quedan ${g(stock, k)} (mínimo ${p.stockMinimo}).`, `/stock?producto=${g(productoIds, k)}`, false, ahora,
      ]),
    ];
    const ultimoPago = pagos.at(-1);
    if (ultimoPago) {
      notificaciones.push([
        adminId, 'pago_registrado', `Pago registrado de ${g(COMERCIOS, ultimoPago.comercio).nombre}`,
        enMiles(ultimoPago.monto), '/cobranzas', true, ultimoPago.ts,
      ]);
    }
    const confirmadoDonPepe = pedidos.filter((p) => p.comercio === 0 && p.estado === 'confirmado').at(-1);
    if (confirmadoDonPepe) {
      notificaciones.push([
        g(usuarioDeComercio, 0), 'pedido_confirmado', 'Tu pedido fue confirmado',
        `Entrega estimada: ${confirmadoDonPepe.fechaEntrega.split('-').reverse().join('/')}`,
        `/pedidos/${confirmadoDonPepe.id}`, false, g(confirmadoDonPepe.pasos, 1).ts,
      ]);
    }
    await insertar(
      c,
      'notificaciones',
      [
        ['usuario_id', 'integer'], ['tipo', 'text'], ['titulo', 'text'], ['mensaje', 'text'],
        ['link', 'text'], ['leida', 'boolean'], ['creado_en', 'timestamptz'],
      ],
      notificaciones,
    );

    // ---------------------------------------------------------------- resumen
    const cuenta = (estado: Estado): number => pedidos.filter((p) => p.estado === estado).length;
    return {
      distribuidoras: 1, zonas: ZONAS.length, comercios: COMERCIOS.length, usuarios: todosLosUsuarios.length,
      categorias: CATEGORIAS.length, productos: catalogo.length,
      pedidos: pedidos.length, 'pedidos entregados': cuenta('entregado'), 'pedidos cancelados': cuenta('cancelado'),
      'pedidos en revisión': cuenta('revisar'), 'pedidos pendientes': cuenta('pendiente'),
      'pedidos confirmados': cuenta('confirmado'), 'pedidos preparados': cuenta('preparado'),
      'líneas de pedido': filasDetalle.length, 'movimientos de stock': movimientos.length,
      pagos: pagos.length, 'pagos anulados': anulados.length, incidencias: filasIncidencias.length,
    };
  });
}
