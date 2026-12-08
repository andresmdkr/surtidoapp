/** Cuántos días de venta conviene tener de stock después de reponer. */
export const DIAS_DE_COBERTURA = 14;
/** Ventana de ventas que se mira para calcular el ritmo de salida de cada producto. */
export const DIAS_DE_HISTORIAL = 30;

export interface Reposicion {
  /** Unidades de venta (cajas, packs…) que salen por día, en promedio de los últimos 30 días. */
  ventaDiaria: number;
  /** Cuántos días alcanza lo que hay disponible al ritmo actual (null si no se vendió nada en el período). */
  diasDeStock: number | null;
  /** Cuánto conviene pedir para cubrir DIAS_DE_COBERTURA días de venta (y nunca quedar bajo el mínimo), en unidades de venta. */
  sugerido: number;
}

/**
 * Reposición sugerida de un producto: se apunta a tener lo que se vende en 14 días (o el mínimo, si es mayor) y se pide
 * la diferencia contra lo que hay disponible (stock menos lo ya reservado por pedidos confirmados).
 */
export function calcularReposicion({ stock, reservado, minimo, vendidoEnElPeriodo }: { stock: number; reservado: number; minimo: number; vendidoEnElPeriodo: number }): Reposicion {
  const ventaDiaria = Math.max(0, vendidoEnElPeriodo) / DIAS_DE_HISTORIAL;
  const disponible = Math.max(0, stock - reservado);
  const objetivo = Math.max(minimo, Math.ceil(ventaDiaria * DIAS_DE_COBERTURA));
  return {
    ventaDiaria: Math.round(ventaDiaria * 10) / 10,
    diasDeStock: ventaDiaria > 0 ? Math.floor(disponible / ventaDiaria) : null,
    sugerido: Math.max(0, objetivo - disponible),
  };
}

/** Ventana de ventas con la que se juzga la rotación de un producto (más larga que la de reposición: ve lo que casi no se mueve). */
export const DIAS_DE_ROTACION = 90;
/** Un producto con stock para más de estos días de venta se considera de baja rotación (hay de más: conviene pedir menos). */
export const DIAS_PARA_BAJA_ROTACION = 60;
/** Un producto dado de alta hace menos días que la ventana no se puede juzgar todavía. */
export const DIAS_PARA_JUZGAR = DIAS_DE_ROTACION;

/**
 * - `sin_ventas`: no se vendió nada en los últimos 90 días (producto parado).
 * - `baja`: se vende, pero lo que hay alcanza para más de 60 días al ritmo de los últimos 90.
 * - `normal`: rota con normalidad.
 * - `nuevo`: se dio de alta hace menos de 90 días y todavía no se puede juzgar.
 */
export type Rotacion = 'sin_ventas' | 'baja' | 'normal' | 'nuevo';

export interface ResultadoRotacion {
  rotacion: Rotacion;
  /** Días que alcanza lo disponible al ritmo de los últimos 90 días (null si no se vendió nada). */
  diasDeCobertura: number | null;
}

export function clasificarRotacion({ disponible, vendidoEnLaVentana, diasDesdeElAlta }: { disponible: number; vendidoEnLaVentana: number; diasDesdeElAlta: number }): ResultadoRotacion {
  const vendido = Math.max(0, vendidoEnLaVentana);
  if (vendido === 0) return { rotacion: diasDesdeElAlta < DIAS_PARA_JUZGAR ? 'nuevo' : 'sin_ventas', diasDeCobertura: null };
  const ritmo = vendido / DIAS_DE_ROTACION;
  const diasDeCobertura = Math.floor(Math.max(0, disponible) / ritmo);
  return { rotacion: diasDeCobertura > DIAS_PARA_BAJA_ROTACION ? 'baja' : 'normal', diasDeCobertura };
}
