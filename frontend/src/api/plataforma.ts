import { pedir } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type EstadoServicio = 'activa' | 'suspendida' | 'baja';
export const ETIQUETA_ESTADO_SERVICIO: Record<EstadoServicio, string> = { activa: 'Activa', suspendida: 'Suspendida', baja: 'De baja' };

export interface Plan {
  id: number;
  nombre: string;
  descripcion: string | null;
  precioMensual: string;
  activo: boolean;
  distribuidoras: number;
}
export interface DatosPlan {
  nombre: string;
  descripcion: string | null;
  precioMensual: string;
  activo: boolean;
}

export type EstadoCobro = 'pendiente' | 'pagado' | 'anulado' | 'vencido';
export const ETIQUETA_ESTADO_COBRO: Record<EstadoCobro, string> = { pendiente: 'Pendiente', pagado: 'Pagada', anulado: 'Anulada', vencido: 'Vencida' };
export type MedioPagoServicio = 'efectivo' | 'transferencia' | 'mercado_pago' | 'otro';
export const ETIQUETA_MEDIO_PAGO: Record<MedioPagoServicio, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', mercado_pago: 'Mercado Pago', otro: 'Otro' };

export interface CobroServicio {
  id: number;
  distribuidoraId: number;
  distribuidora: string;
  periodo: string;
  concepto: string;
  importe: string;
  emitidoEn: string;
  fechaVencimiento: string;
  estado: EstadoCobro;
  diasDeAtraso: number;
  pagadoEn: string | null;
  medioPago: MedioPagoServicio | null;
  referencia: string | null;
  anuladoMotivo: string | null;
}

export interface Cumplimiento {
  cuotas: number;
  pagadasATermino: number;
  pagadasConDemora: number;
  impagas: number;
  porcentaje: number | null;
  demoraPromedioDias: number;
  importeVencido: string;
  diasDeAtrasoMaximo: number;
}

export interface ResumenDistribuidora {
  id: number;
  nombre: string;
  cuit: string | null;
  estado: EstadoServicio;
  estadoMotivo: string | null;
  estadoCambiadoEn: string | null;
  plan: { id: number; nombre: string } | null;
  precioMensual: string | null;
  diaVencimiento: number;
  servicioDesde: string;
  adminEmail: string | null;
  comercios: number;
  pedidosMes: number;
  ultimoAcceso: string | null;
  cumplimiento: Cumplimiento;
}

export interface DetalleDistribuidora extends ResumenDistribuidora {
  razonSocial: string | null;
  condicionIva: string | null;
  domicilio: string | null;
  puntoVenta: number | null;
  ambienteArca: string;
  delegacionVerificadaEn: string | null;
  creadoEn: string;
  cobros: CobroServicio[];
}

export interface ResumenPlataforma {
  distribuidoras: { activas: number; suspendidas: number; baja: number };
  ingresoMensualRecurrente: string;
  mes: { periodo: string; emitido: string; cobrado: string; pendiente: string };
  vencido: { importe: string; distribuidoras: number };
  enMora: { id: number; nombre: string; importe: string; diasDeAtraso: number }[];
}

export interface DatosNuevaDistribuidora {
  nombre: string;
  razonSocial: string | null;
  cuit: string | null;
  condicionIva: 'responsable_inscripto' | 'monotributo' | 'exento' | null;
  domicilio: string | null;
  puntoVenta: number | null;
  admin: { nombre: string; email: string };
  planId: number | null;
  precioMensual: string | null;
  diaVencimiento: number;
}

export interface Suscripcion {
  estado: EstadoServicio;
  plan: { id: number; nombre: string } | null;
  precioMensual: string | null;
  diaVencimiento: number;
  servicioDesde: string;
  cobros: CobroServicio[];
  pendiente: string;
  vencido: { importe: string; cuotas: number; diasDeAtraso: number };
  proximoVencimiento: string | null;
  delegacionVerificadaEn: string | null;
}

export const resumenPlataforma = (): Promise<ResumenPlataforma> => pedir('/plataforma/resumen');

export const listarPlanes = (): Promise<Plan[]> => pedir('/plataforma/planes');
export const crearPlan = (datos: DatosPlan): Promise<Plan> => pedir('/plataforma/planes', { metodo: 'POST', cuerpo: datos });
export const editarPlan = (id: number, datos: DatosPlan): Promise<Plan> => pedir(`/plataforma/planes/${id}`, { metodo: 'PUT', cuerpo: datos });

export const listarDistribuidoras = (f: { estado?: EstadoServicio | ''; buscar?: string } = {}): Promise<ResumenDistribuidora[]> => pedir(`/plataforma/distribuidoras${construirConsulta({ ...f })}`);
export const obtenerDistribuidora = (id: number): Promise<DetalleDistribuidora> => pedir(`/plataforma/distribuidoras/${id}`);
export const crearDistribuidora = (datos: DatosNuevaDistribuidora): Promise<{ distribuidora: ResumenDistribuidora; admin: { email: string; passwordTemporal: string } }> =>
  pedir('/plataforma/distribuidoras', { metodo: 'POST', cuerpo: datos });
export const editarSuscripcion = (id: number, datos: { planId: number | null; precioMensual: string | null; diaVencimiento: number }): Promise<ResumenDistribuidora> =>
  pedir(`/plataforma/distribuidoras/${id}/suscripcion`, { metodo: 'PUT', cuerpo: datos });
export const cambiarEstadoDistribuidora = (id: number, estado: EstadoServicio, motivo?: string): Promise<ResumenDistribuidora> =>
  pedir(`/plataforma/distribuidoras/${id}/estado`, { metodo: 'POST', cuerpo: { estado, motivo } });
export const restablecerAdminDeDistribuidora = (id: number): Promise<{ email: string; passwordTemporal: string }> => pedir(`/plataforma/distribuidoras/${id}/restablecer-admin`, { metodo: 'POST' });
export const emitirCobro = (distribuidoraId: number, periodo: string): Promise<CobroServicio> => pedir(`/plataforma/distribuidoras/${distribuidoraId}/cobros`, { metodo: 'POST', cuerpo: { periodo } });

export interface FiltrosCobros {
  pagina?: number;
  limite?: number;
  estado?: EstadoCobro | '';
  distribuidoraId?: number | '';
  periodo?: string;
}
export const listarCobrosServicio = (f: FiltrosCobros): Promise<Pagina<CobroServicio>> => pedir(`/plataforma/cobros${construirConsulta({ ...f })}`);
export const pagarCobro = (id: number, datos: { medio: MedioPagoServicio; referencia: string | null }): Promise<CobroServicio> => pedir(`/plataforma/cobros/${id}/pagar`, { metodo: 'POST', cuerpo: datos });
export const anularCobro = (id: number, motivo: string): Promise<CobroServicio> => pedir(`/plataforma/cobros/${id}/anular`, { metodo: 'POST', cuerpo: { motivo } });

export const obtenerSuscripcion = (): Promise<Suscripcion> => pedir('/suscripcion');
