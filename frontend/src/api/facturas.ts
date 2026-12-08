import { pedir, pedirArchivo } from './cliente';
import { construirConsulta, type Pagina } from './comun';

export type TipoFactura = 'A' | 'B' | 'C';
export type AmbienteArca = 'simulado' | 'homologacion' | 'produccion';

export const ETIQUETA_AMBIENTE: Record<AmbienteArca, string> = { simulado: 'Simulada', homologacion: 'Pruebas ARCA', produccion: 'Real' };

export interface Factura {
  id: number;
  pedidoId: number;
  pedidoNumero: number;
  comercio: { id: number; nombre: string };
  tipo: TipoFactura;
  ambiente: AmbienteArca;
  puntoVenta: number;
  numero: number | null;
  numeroCompleto: string | null;
  fechaEmision: string | null;
  cae: string | null;
  caeVencimiento: string | null;
  importeNeto: string;
  importeIva: string;
  importeTotal: string;
  estado: 'pendiente' | 'emitida' | 'error' | 'anulada';
  errorDetalle: string | null;
  creadoEn: string;
  /** true si es la nota de crédito que anula otra factura. */
  esNotaCredito: boolean;
  facturaAsociada: { id: number; tipo: TipoFactura; numeroCompleto: string } | null;
  /** En una factura anulada: su nota de crédito. */
  notaCredito: { id: number; numeroCompleto: string; fechaEmision: string | null } | null;
  anuladaEn: string | null;
  motivoAnulacion: string | null;
}

export interface PedidoPendiente {
  pedidoId: number;
  numero: number;
  comercio: { id: number; nombre: string; condicionIva: string | null };
  /** Tipo de factura que se va a emitir: lo definen la condición frente al IVA de la distribuidora y la del comercio. */
  tipoPrevisto: TipoFactura | null;
  total: string;
  entregadoEn: string | null;
  errorDetalle: string | null;
}

export type CondicionIvaEmisor = 'responsable_inscripto' | 'monotributo' | 'exento';

export interface ConfiguracionFacturacion {
  razonSocial: string | null;
  nombre: string;
  cuit: string | null;
  condicionIva: CondicionIvaEmisor | null;
  domicilio: string | null;
  inicioActividades: string | null;
  puntoVenta: number | null;
  ambienteArca: 'homologacion' | 'produccion';
}

export interface DelegacionArca {
  modo: 'simulado' | 'real';
  /** Certificado de SurtidoAPP: a quién hay que delegar el servicio en ARCA. */
  proveedor: { cuit: string | null; nombre: string | null; venceEn: string | null } | null;
  verificadaEn: string | null;
}

export interface ResultadoVerificacion {
  ok: boolean;
  modo: 'simulado' | 'real';
  mensaje: string;
  puntosDeVenta: number[];
}

export interface EstadoFacturacion {
  delegacion: DelegacionArca;
  configuracion: ConfiguracionFacturacion;
  faltantes: string[];
  arca: { modo: 'simulado' | 'real'; ambiente: AmbienteArca; servidores: { app: string; db: string; auth: string } | null; error: string | null } | null;
}

export const estadoFacturacion = (): Promise<EstadoFacturacion> => pedir('/facturacion/estado');
export const verificarDelegacion = (): Promise<ResultadoVerificacion> => pedir('/facturacion/verificar-delegacion', { metodo: 'POST' });
export const guardarConfiguracion = (datos: Partial<Omit<ConfiguracionFacturacion, 'nombre'>>): Promise<ConfiguracionFacturacion> => pedir('/facturacion/configuracion', { metodo: 'PATCH', cuerpo: datos });
export const listarPendientes = (f: { pagina?: number; limite?: number; buscar?: string }): Promise<Pagina<PedidoPendiente>> => pedir(`/facturacion/pendientes${construirConsulta({ ...f })}`);
export const listarFacturas = (f: { pagina?: number; limite?: number; estado?: string; buscar?: string; comercioId?: number }): Promise<Pagina<Factura>> => pedir(`/facturas${construirConsulta({ ...f })}`);
export const facturarPedido = (pedidoId: number): Promise<Factura> => pedir(`/pedidos/${pedidoId}/facturar`, { metodo: 'POST', cuerpo: {} });
/** Anula una factura emitida: se emite la nota de crédito que la compensa. Devuelve la factura anulada. */
export const anularFactura = (id: number, motivo: string): Promise<Factura> => pedir(`/facturas/${id}/anular`, { metodo: 'POST', cuerpo: { motivo } });
export const descargarPdfFactura = (id: number): Promise<Blob> => pedirArchivo(`/facturas/${id}/pdf`);

/** Abre el PDF de una factura en una pestaña nueva (se descarga con la sesión, porque la ruta necesita el token). */
export async function abrirPdfFactura(id: number): Promise<void> {
  const url = URL.createObjectURL(await descargarPdfFactura(id));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
