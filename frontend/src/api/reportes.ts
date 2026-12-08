import { pedir, pedirArchivo } from './cliente';
import { construirConsulta } from './comun';

export type NombreReporte = 'ventas' | 'productos' | 'comercios' | 'zonas' | 'preventistas' | 'perdidas' | 'faltantes';
export type Agrupacion = 'dia' | 'semana' | 'mes';

export interface Columna {
  clave: string;
  titulo: string;
  tipo: 'texto' | 'entero' | 'moneda' | 'porcentaje';
}

export interface Tabla {
  nombre: NombreReporte;
  titulo: string;
  desde: string;
  hasta: string;
  columnas: Columna[];
  filas: Record<string, string | number | null>[];
  totales: Record<string, string | number | null> | null;
}

export interface ResumenVentas {
  mes: { desde: string; hasta: string };
  ventasMes: string;
  ventasMesAnterior: string;
  diaDelMes: number;
  variacionPct: number | null;
  pedidosMes: number;
  ticketPromedio: string;
  ventasPorMes: { mes: string; total: string }[];
  porZona: { zona: string; total: string; porcentaje: number }[];
  topProductos: { nombre: string; unidades: number; importe: string }[];
  pedidosPorConfirmar: { pendiente: number; revisar: number };
}

export interface FiltrosReporte {
  desde?: string;
  hasta?: string;
  agrupar?: Agrupacion;
  limite?: number;
}

export const resumenVentas = (): Promise<ResumenVentas> => pedir('/reportes/resumen');
export const obtenerReporte = (nombre: NombreReporte, f: FiltrosReporte): Promise<Tabla> => pedir(`/reportes/${nombre}${construirConsulta({ ...f })}`);

/** Descarga el reporte como CSV (se abre directo en Excel) con el nombre que propone el servidor. */
export async function descargarReporteCsv(nombre: NombreReporte, f: FiltrosReporte): Promise<void> {
  const blob = await pedirArchivo(`/reportes/${nombre}${construirConsulta({ ...f, formato: 'csv' })}`);
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `${nombre}-${f.desde ?? 'mes'}_${f.hasta ?? 'actual'}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
