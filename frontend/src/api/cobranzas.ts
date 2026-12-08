import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type MedioPago = 'efectivo' | 'transferencia' | 'mercado_pago' | 'otro';

export const ETIQUETA_MEDIO: Record<MedioPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  mercado_pago: 'Mercado Pago',
  otro: 'Otro',
};

export interface Deuda {
  movimientoId: number;
  pedidoId: number | null;
  pedidoNumero: number | null;
  concepto: string | null;
  fechaVencimiento: string | null;
  importe: string;
  pendiente: string;
  vencida: boolean;
  diasAtraso: number;
}

export interface CuentaComercio {
  comercio: { id: number; nombre: string };
  /** Lo que el comercio debe (negativo = saldo a favor). */
  saldo: string;
  vencido: string;
  limiteCredito: string | null;
  creditoDisponible: string | null;
  deudas: Deuda[];
}

export interface Movimiento {
  id: number;
  fecha: string;
  tipo: 'debito' | 'credito';
  origen: 'pedido' | 'pago' | 'anulacion_pago' | 'nota_credito' | 'ajuste';
  importe: string;
  concepto: string | null;
  fechaVencimiento: string | null;
  pedidoId: number | null;
  pedidoNumero: number | null;
  medio: MedioPago | null;
  saldoResultante: string;
}

export interface Pago {
  id: number;
  fecha: string;
  comercio: { id: number; nombre: string };
  monto: string;
  medio: MedioPago;
  referencia: string | null;
  registradoPor: string | null;
  anulado: boolean;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  aplicado: string;
}

export interface Deudor {
  id: number;
  nombre: string;
  zona: string | null;
  saldo: string;
  vencido: string;
  limiteCredito: string | null;
  ultimoPago: string | null;
  vencidaDesde: string | null;
  diasAtraso: number;
}

export interface ResumenCobranzas {
  cobradoMes: string;
  cobradoMesAnterior: string;
  /** Lo cobrado el mes anterior hasta el mismo día del mes (para comparar períodos iguales). */
  cobradoMesAnteriorAlDia: string;
  /** Día del mes hasta el que se compara (hoy). */
  diaDelMes: number;
  aCobrar: string;
  vencido: string;
  comerciosConDeuda: number;
  comerciosVencidos: number;
  aFavor: string;
  comerciosAFavor: number;
}

export interface DatosPago {
  comercioId: number;
  monto: string;
  medio: MedioPago;
  referencia: string | null;
  claveIdempotencia: string;
}

export const resumenCobranzas = (): Promise<ResumenCobranzas> => pedir('/cobranzas/resumen');
export type EstadoCuenta = 'deuda' | 'vencidos' | 'a_favor' | 'al_dia' | 'todos';
export const listarDeudores = (f: { pagina?: number; limite?: number; vencidos?: boolean; estado?: EstadoCuenta; buscar?: string }): Promise<Pagina<Deudor>> => pedir(`/cobranzas/deudores${construirConsulta({ ...f })}`);
export const listarPagosRecientes = (f: { pagina?: number; limite?: number }): Promise<Pagina<Pago>> => pedir(`/pagos${construirConsulta({ ...f })}`);
/** Los cobros que registró la propia persona, con lo cobrado hoy (sin los anulados). */
export interface MisPagos extends Pagina<Pago> {
  cobradoHoy: string;
  cantidadHoy: number;
}
export const listarMisPagos = (f: { pagina?: number; limite?: number }): Promise<MisPagos> => pedir(`/pagos/mios${construirConsulta({ ...f })}`);
export const cuentaDeComercio = (id: number): Promise<CuentaComercio> => pedir(`/cobranzas/comercios/${id}/cuenta`);
export const movimientosDeComercio = (id: number, pagina: number): Promise<Pagina<Movimiento>> => pedir(`/cobranzas/comercios/${id}/movimientos${construirConsulta({ pagina, limite: 10 })}`);
export const pagosDeComercio = (id: number): Promise<Pagina<Pago>> => pedir(`/pagos${construirConsulta({ comercioId: id, limite: 10 })}`);
export const registrarPago = (datos: DatosPago): Promise<{ pago: Pago; cuenta: CuentaComercio }> => pedir('/pagos', { metodo: 'POST', cuerpo: datos });
export const anularPago = (id: number, motivo: string): Promise<Pago> => pedir(`/pagos/${id}/anular`, { metodo: 'POST', cuerpo: { motivo } });

export const miCuenta = (): Promise<CuentaComercio> => pedir('/mi-cuenta');
export const misMovimientos = (pagina: number): Promise<Pagina<Movimiento>> => pedir(`/mi-cuenta/movimientos${construirConsulta({ pagina, limite: 10 })}`);
export const misPagos = (): Promise<Pagina<Pago>> => pedir(`/mi-cuenta/pagos${construirConsulta({ limite: 10 })}`);
