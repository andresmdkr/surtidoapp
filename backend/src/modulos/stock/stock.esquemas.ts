import { z } from 'zod';
import { esquemaFecha, esquemaIdNumerico, esquemaPaginacion } from '../../utilidades/esquemas.js';

/** Tipos que una persona puede cargar a mano. El egreso por pedido lo genera solo el sistema. */
export const TIPOS_MANUALES = ['ingreso', 'ajuste', 'devolucion'] as const;

export const esquemaMovimiento = z
  .object({
    productoId: esquemaIdNumerico,
    tipo: z.enum(TIPOS_MANUALES),
    cantidad: z.number({ invalid_type_error: 'La cantidad tiene que ser un número' }).int('La cantidad tiene que ser un número entero').min(-1_000_000).max(1_000_000),
    motivo: z.string().trim().max(300, 'El motivo es demasiado largo').optional(),
  })
  .superRefine((d, ctx) => {
    if (d.cantidad === 0) ctx.addIssue({ code: 'custom', path: ['cantidad'], message: 'La cantidad no puede ser cero' });
    if ((d.tipo === 'ingreso' || d.tipo === 'devolucion') && d.cantidad < 0) {
      ctx.addIssue({ code: 'custom', path: ['cantidad'], message: 'En un ingreso o una devolución la cantidad tiene que ser positiva' });
    }
    if (d.tipo === 'ajuste' && (d.motivo?.length ?? 0) < 3) {
      ctx.addIssue({ code: 'custom', path: ['motivo'], message: 'Un ajuste necesita un motivo (por ejemplo, "inventario físico")' });
    }
  });

/**
 * Varios productos en un solo movimiento (por ejemplo, al llegar un camión con mercadería): comparten el tipo y el
 * motivo. En un ingreso o una devolución cada línea trae la `cantidad` que entra; en un ajuste, el `stockContado`
 * (lo que hay realmente en el depósito, y el sistema calcula la diferencia) o directamente la diferencia con signo en `cantidad`. O se registra todo o no se registra nada.
 */
export const esquemaLoteMovimientos = z
  .object({
    tipo: z.enum(TIPOS_MANUALES),
    motivo: z.string().trim().max(300, 'El motivo es demasiado largo').optional(),
    lineas: z
      .array(
        z.object({
          productoId: esquemaIdNumerico,
          cantidad: z.number().int('La cantidad tiene que ser un número entero').min(-1_000_000).max(1_000_000).optional(),
          stockContado: z.number().int('El stock contado tiene que ser un número entero').min(0, 'El stock contado no puede ser negativo').max(10_000_000).optional(),
        }),
      )
      .min(1, 'Agregá al menos un producto')
      .max(100, 'Se pueden registrar hasta 100 productos por vez'),
  })
  .superRefine((d, ctx) => {
    const vistos = new Set<number>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.productoId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoId'], message: 'El producto está repetido' });
      vistos.add(l.productoId);
      if (d.tipo === 'ajuste') {
        // Un ajuste se indica con el stock contado o con una diferencia (suma o resta), pero no con las dos cosas.
        if ((l.stockContado === undefined) === (l.cantidad === undefined)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'stockContado'], message: 'Indicá el stock contado o la diferencia (una sola de las dos)' });
        else if (l.cantidad === 0) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'cantidad'], message: 'La diferencia no puede ser cero' });
      } else if (l.cantidad === undefined || l.cantidad < 1) {
        ctx.addIssue({ code: 'custom', path: ['lineas', i, 'cantidad'], message: l.cantidad === undefined ? 'Indicá la cantidad' : 'La cantidad tiene que ser mayor a cero' });
      }
    });
    if (d.tipo === 'ajuste' && (d.motivo?.length ?? 0) < 3) {
      ctx.addIssue({ code: 'custom', path: ['motivo'], message: 'Un ajuste necesita un motivo (por ejemplo, "inventario físico")' });
    }
  });

export const esquemaFiltrosMovimientos = esquemaPaginacion.extend({
  productoId: esquemaIdNumerico.optional(),
  tipo: z.enum(['ingreso', 'egreso_pedido', 'ajuste', 'devolucion']).optional(),
  desde: esquemaFecha.optional(),
  hasta: esquemaFecha.optional(),
  buscar: z.string().trim().max(100).optional(),
});

export const ESTADOS_DE_EXISTENCIA = ['todos', 'sin_stock', 'stock_bajo', 'baja_rotacion', 'sin_ventas'] as const;
export const ORDENES_DE_EXISTENCIA = ['nombre', 'stock', 'valor', 'rotacion'] as const;

/** Existencias: todos los productos activos con su stock, ritmo de venta y rotación. */
export const esquemaFiltrosExistencias = esquemaPaginacion.extend({
  buscar: z.string().trim().max(100).optional(),
  categoriaId: esquemaIdNumerico.optional(),
  estado: z.enum(ESTADOS_DE_EXISTENCIA).default('todos'),
  orden: z.enum(ORDENES_DE_EXISTENCIA).default('nombre'),
});

export type FiltrosExistencias = z.infer<typeof esquemaFiltrosExistencias>;
export type DatosLoteMovimientos = z.infer<typeof esquemaLoteMovimientos>;
export type DatosMovimiento = z.infer<typeof esquemaMovimiento>;
export type FiltrosMovimientos = z.infer<typeof esquemaFiltrosMovimientos>;
