import type { Categoria, Producto, ProductoCatalogo } from '../src/api/catalogo';
import type { AlertaStock, Movimiento } from '../src/api/stock';

export const CATEGORIAS: Categoria[] = [
  { id: 1, nombre: 'Yerbas e infusiones', cantidadProductos: 11 },
  { id: 2, nombre: 'Bebidas', cantidadProductos: 22 },
  { id: 3, nombre: 'Panadería', cantidadProductos: 0 },
];

export function producto(extra: Partial<Producto> = {}): Producto {
  return {
    id: 1,
    codigo: 'YER-001',
    nombre: 'Yerba mate Playadito 1 kg',
    descripcion: null,
    imagenUrl: null,
    categoriaId: 1,
    categoriaNombre: 'Yerbas e infusiones',
    unidadVenta: 'caja',
    unidadesPorBulto: 10,
    precio: '62000.00',
    alicuotaIva: 21,
    precioNeto: '51239.67',
    stock: 40,
    stockReservado: 0,
    stockDisponible: 40,
    stockMinimo: 12,
    bajoMinimo: false,
    activo: true,
    precioActualizadoEn: '2026-10-01T11:00:00.000Z',
    etiquetas: [],
    ...extra,
  };
}

export const PRODUCTOS: Producto[] = [
  producto(),
  producto({ id: 2, codigo: 'BEB-001', nombre: 'Coca-Cola 2,25 L', categoriaId: 2, categoriaNombre: 'Bebidas', unidadVenta: 'pack', unidadesPorBulto: 6, precio: '24000.00', precioNeto: '19834.71', stock: 8, stockMinimo: 20, bajoMinimo: true, stockDisponible: 8 }),
  producto({ id: 3, codigo: null, nombre: 'Leche larga vida 1 L', categoriaId: null, categoriaNombre: null, unidadVenta: 'pack', unidadesPorBulto: 12, precio: '22000.00', alicuotaIva: 10.5, precioNeto: '19909.05', stock: 0, stockMinimo: 10, bajoMinimo: true, stockDisponible: 0, activo: false }),
];

export function productoCatalogo(extra: Partial<ProductoCatalogo> = {}): ProductoCatalogo {
  return {
    id: 1,
    codigo: 'YER-001',
    nombre: 'Yerba mate Playadito 1 kg',
    descripcion: null,
    imagenUrl: null,
    categoriaId: 1,
    categoriaNombre: 'Yerbas e infusiones',
    unidadVenta: 'caja',
    unidadesPorBulto: 10,
    precio: '62000.00',
    alicuotaIva: 21,
    precioNeto: '51239.67',
    disponibilidad: 'disponible',
    ...extra,
  };
}

export const ALERTAS: AlertaStock[] = [
  { id: 2, codigo: 'BEB-001', nombre: 'Coca-Cola 2,25 L', categoriaNombre: 'Bebidas', stock: 0, stockReservado: 0, stockMinimo: 20, unidadVenta: 'pack', unidadesPorBulto: 6, faltante: 20, sinStock: true, ventaDiaria: 2.5, diasDeStock: 0, sugerido: 35 },
  { id: 4, codigo: 'GAL-003', nombre: 'Galletitas Traviata 303 g', categoriaNombre: 'Galletitas y alfajores', stock: 3, stockReservado: 1, stockMinimo: 8, unidadVenta: 'pack', unidadesPorBulto: 12, faltante: 5, sinStock: false, ventaDiaria: 0, diasDeStock: null, sugerido: 5 },
];

export const MOVIMIENTOS: Movimiento[] = [
  { id: 30, fecha: '2026-10-05T15:05:00.000Z', tipo: 'ingreso', cantidad: 24, stockResultante: 40, motivo: 'Compra al proveedor', producto: { id: 1, nombre: 'Yerba mate Playadito 1 kg', codigo: 'YER-001' }, usuarioNombre: 'Martín Rojas', pedidoNumero: null },
  { id: 29, fecha: '2026-10-05T14:00:00.000Z', tipo: 'egreso_pedido', cantidad: -3, stockResultante: 16, motivo: 'Entrega de pedido', producto: { id: 2, nombre: 'Coca-Cola 2,25 L', codigo: 'BEB-001' }, usuarioNombre: 'Diego Aguirre', pedidoNumero: 1234 },
  { id: 28, fecha: '2026-10-04T13:00:00.000Z', tipo: 'ajuste', cantidad: -2, stockResultante: 13, motivo: 'Rotura', producto: { id: 2, nombre: 'Coca-Cola 2,25 L', codigo: 'BEB-001' }, usuarioNombre: 'Martín Rojas', pedidoNumero: null },
];

// ---------------------------------------------------------------------------- comercios, zonas, usuarios
import type { Comercio, ComercioDetalle } from '../src/api/comercios';
import type { Usuario } from '../src/api/usuarios';
import type { Zona } from '../src/api/zonas';

export const ZONAS: Zona[] = [
  { id: 1, nombre: 'Capital · Centro', diasEntrega: [1, 3, 5], proximaEntrega: '2026-10-07', cantidadComercios: 9 },
  { id: 2, nombre: 'Rivadavia', diasEntrega: [2, 4], proximaEntrega: '2026-10-06', cantidadComercios: 8 },
  { id: 5, nombre: 'Zona nueva', diasEntrega: [6], proximaEntrega: '2026-10-10', cantidadComercios: 0 },
];

export function comercio(extra: Partial<Comercio> = {}): Comercio {
  return {
    id: 1,
    nombre: 'Kiosco Don Pepe',
    razonSocial: 'José Ferreyra',
    cuit: '20-12345678-6',
    condicionIva: 'monotributo',
    direccion: 'Av. Ignacio de la Roza 480 Este, San Juan',
    telefono: '264 4123-456',
    email: 'kiosco.don.pepe@example.com',
    contacto: 'José Ferreyra',
    zona: { id: 1, nombre: 'Capital · Centro' },
    preventista: null,
    ubicacion: null,
    activo: true,
    creadoEn: '2025-09-15T12:00:00.000Z',
    cuenta: { saldo: '300000.00', vencido: '0.00', limiteCredito: '1500000.00', creditoDisponible: '1200000.00', excedido: false },
    ...extra,
  };
}

export const COMERCIOS: Comercio[] = [
  comercio(),
  comercio({ id: 2, nombre: 'Almacén Los Pinos', cuit: '30-50001091-2', condicionIva: 'responsable_inscripto', direccion: 'Laprida 1120 Oeste', cuenta: { saldo: '2400000.00', vencido: '850000.00', limiteCredito: '3000000.00', creditoDisponible: '600000.00', excedido: false } }),
  comercio({ id: 3, nombre: 'Kiosco Tito', cuit: null, condicionIva: 'consumidor_final', direccion: null, zona: null, cuenta: { saldo: '0.00', vencido: '0.00', limiteCredito: '0.00', creditoDisponible: '0.00', excedido: false } }),
  comercio({ id: 4, nombre: 'Minimercado El Sol', cuit: '30-71234567-8', condicionIva: 'responsable_inscripto', activo: false, cuenta: { saldo: '9000000.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, excedido: false } }),
];

export const USUARIOS_DE_COMERCIO = [
  { id: 20, nombre: 'José Ferreyra', email: 'kiosco.don.pepe@example.com', activo: true, debeCambiarPassword: false, ultimoAccesoEn: '2026-10-05T15:00:00.000Z' },
  { id: 36, nombre: 'Carla Ferreyra', email: 'empleado.don.pepe@example.com', activo: false, debeCambiarPassword: true, ultimoAccesoEn: null },
];

export function detalle(extra: Partial<ComercioDetalle> = {}): ComercioDetalle {
  return {
    ...comercio(),
    zonaDetalle: { id: 1, nombre: 'Capital · Centro', diasEntrega: [1, 3, 5], proximaEntrega: '2026-10-07' },
    estadisticas: { pedidosEntregados: 48, totalComprado: '12500000.00', ultimoPedidoId: 1545, ultimoPedido: '2026-10-05T15:05:00.000Z', pedidosAbiertos: 1 },
    usuarios: USUARIOS_DE_COMERCIO,
    ...extra,
  };
}

export function usuario(extra: Partial<Usuario> = {}): Usuario {
  return {
    id: 1,
    nombre: 'Martín Rojas',
    email: 'admin@marquez.test',
    rol: 'admin',
    activo: true,
    comercioId: null,
    comercioNombre: null,
    comisionPorcentaje: null,
    debeCambiarPassword: false,
    ultimoAccesoEn: '2026-10-05T15:00:00.000Z',
    creadoEn: '2025-09-01T12:00:00.000Z',
    ...extra,
  };
}

export const USUARIOS: Usuario[] = [
  usuario(),
  usuario({ id: 2, nombre: 'Lucía Fernández', email: 'vendedor@marquez.test', rol: 'vendedor' }),
  usuario({ id: 20, nombre: 'José Ferreyra', email: 'kiosco.don.pepe@example.com', rol: 'comercio', comercioId: 1, comercioNombre: 'Kiosco Don Pepe', ultimoAccesoEn: null, debeCambiarPassword: true }),
  usuario({ id: 36, nombre: 'Carla Ferreyra', email: 'empleado.don.pepe@example.com', rol: 'comercio', comercioId: 1, comercioNombre: 'Kiosco Don Pepe', activo: false }),
];
