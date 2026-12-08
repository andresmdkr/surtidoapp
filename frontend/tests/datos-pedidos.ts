import type { ProductoCatalogo } from '../src/api/catalogo';
import type { MiComercio, ParaRepetir, PedidoDetalle, PedidoResumen } from '../src/api/pedidos';
import type { ItemCarrito } from '../src/carrito/ContextoCarrito';
import { productoCatalogo } from './datos';

export const YERBA = productoCatalogo({ id: 1, nombre: 'Yerba mate Playadito 1 kg', precio: '1210.00', alicuotaIva: 21 });
export const GALLETITAS = productoCatalogo({ id: 2, nombre: 'Galletitas Traviata 303 g', precio: '1105.00', alicuotaIva: 10.5, unidadVenta: 'bulto', unidadesPorBulto: 12, disponibilidad: 'ultimas', categoriaId: 4 });
export const GASEOSA = productoCatalogo({ id: 3, nombre: 'Coca-Cola 2,25 L', precio: '2400.00', unidadVenta: 'pack', unidadesPorBulto: 6, disponibilidad: 'sin_stock', categoriaId: 2 });

export const PRODUCTOS_CATALOGO: ProductoCatalogo[] = [YERBA, GALLETITAS, GASEOSA];

export function item(p: ProductoCatalogo, cantidad: number): ItemCarrito {
  return {
    productoId: p.id,
    nombre: p.nombre,
    codigo: p.codigo,
    imagenUrl: p.imagenUrl,
    unidadVenta: p.unidadVenta,
    unidadesPorBulto: p.unidadesPorBulto,
    precio: p.precio,
    alicuotaIva: p.alicuotaIva,
    disponibilidad: p.disponibilidad,
    cantidad,
  };
}

/** Deja un carrito guardado en el navegador, como si la persona ya lo hubiera armado. */
export function sembrarCarrito(usuarioId: number, items: ItemCarrito[], clave = 'clave-de-prueba-0001'): void {
  localStorage.setItem(`marquez.carrito.${usuarioId}`, JSON.stringify({ items, clave }));
}
export const leerCarrito = (usuarioId: number): { items: ItemCarrito[]; clave: string } | null => {
  const crudo = localStorage.getItem(`marquez.carrito.${usuarioId}`);
  return crudo ? (JSON.parse(crudo) as { items: ItemCarrito[]; clave: string }) : null;
};

export const MI_COMERCIO: MiComercio = {
  id: 5,
  nombre: 'Kiosco Don Pepe',
  zona: { id: 1, nombre: 'Capital · Centro', diasEntrega: [1, 3, 5], proximaEntrega: '2026-10-07' },
  cuenta: { saldo: '300000.00', vencido: '0.00', limiteCredito: '1500000.00', creditoDisponible: '1200000.00', excedido: false },
};

export function pedidoResumen(extra: Partial<PedidoResumen> = {}): PedidoResumen {
  return { id: 101, numero: 1545, estado: 'confirmado', fechaEntrega: '2026-10-07', total: '5840.00', cantidadLineas: 2, creadoEn: '2026-10-05T15:05:00.000Z', comercio: { id: 5, nombre: 'Kiosco Don Pepe', zona: 'Capital · Centro', direccion: 'Mitre 450, San Juan', telefono: '264 4000-000' }, motivos: [], cargadoPor: null, ...extra };
}

export const PEDIDOS: PedidoResumen[] = [
  pedidoResumen(),
  pedidoResumen({ id: 100, numero: 1541, estado: 'pendiente', fechaEntrega: '2026-10-09', total: '12500.00', cantidadLineas: 1, creadoEn: '2026-10-04T12:00:00.000Z' }),
  pedidoResumen({ id: 99, numero: 1530, estado: 'entregado', fechaEntrega: '2026-10-02', total: '8000.50', creadoEn: '2026-10-01T12:00:00.000Z' }),
  pedidoResumen({ id: 98, numero: 1522, estado: 'cancelado', fechaEntrega: '2026-09-30', total: '3000.00', creadoEn: '2026-09-28T12:00:00.000Z' }),
];

export function pedidoDetalle(extra: Partial<PedidoDetalle> = {}): PedidoDetalle {
  return {
    ...pedidoResumen(),
    observaciones: 'Dejar con el encargado',
    creadoPor: 'José Ferreyra',
    subtotalNeto: '5000.00',
    totalIva: '840.00',
    lineas: [
      { id: 1, producto: { id: 1, nombre: 'Yerba mate Playadito 1 kg', codigo: 'YER-001', unidadVenta: 'caja', unidadesPorBulto: 10, imagenUrl: null }, cantidad: 3, precioUnitario: '1210.00', alicuotaIva: 21, subtotal: '3630.00' },
      { id: 2, producto: { id: 2, nombre: 'Galletitas Traviata 303 g', codigo: 'GAL-003', unidadVenta: 'bulto', unidadesPorBulto: 12, imagenUrl: null }, cantidad: 2, precioUnitario: '1105.00', alicuotaIva: 10.5, subtotal: '2210.00' },
    ],
    historial: [
      { estado: 'pendiente', fecha: '2026-10-05T15:05:00.000Z', usuarioNombre: 'José Ferreyra', comentario: 'Pedido enviado' },
      { estado: 'confirmado', fecha: '2026-10-05T18:00:00.000Z', usuarioNombre: 'Martín Rojas', comentario: null },
    ],
    incidencias: [],
    puedeCancelar: false,
    ...extra,
  };
}

export function paraRepetir(extra: Partial<ParaRepetir> = {}): ParaRepetir {
  return {
    pedido: { id: 101, numero: 1545, creadoEn: '2026-10-05T15:05:00.000Z' },
    lineas: [
      { productoId: 1, nombre: 'Yerba mate Playadito 1 kg', codigo: 'YER-001', imagenUrl: null, unidadVenta: 'caja', unidadesPorBulto: 10, cantidad: 3, precio: '1300.00', alicuotaIva: 21, disponibilidad: 'disponible' },
      { productoId: 2, nombre: 'Galletitas Traviata 303 g', codigo: 'GAL-003', imagenUrl: null, unidadVenta: 'bulto', unidadesPorBulto: 12, cantidad: 2, precio: '1105.00', alicuotaIva: 10.5, disponibilidad: 'ultimas' },
    ],
    omitidos: [],
    ...extra,
  };
}
