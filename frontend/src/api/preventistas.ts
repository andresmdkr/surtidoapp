import { pedir } from './cliente';

/** Un comercio de la cartera, como se lo ve en la ruta de visitas. */
export interface ComercioParaVisitar {
  id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  zona: string | null;
  /** Próximo día de reparto de su zona (aaaa-mm-dd). */
  proximaEntrega: string | null;
  ultimoPedido: string | null;
  diasSinPedir: number | null;
  /** Ya tiene un pedido en curso. */
  pedidoEnCurso: boolean;
  pedidoEnCursoId: number | null;
  deudaVencida: string;
}

export interface ResumenDelPreventista {
  mes: { desde: string; hasta: string };
  ventasMes: string;
  ventasMesAnterior: string;
  pedidosEntregados: number;
  cargadosPorMi: number;
  comisionPorcentaje: number | null;
  comisionEstimada: string | null;
  /** Días sin pedir a partir de los cuales se marca un comercio para ir a buscarlo. */
  diasSinPedir: number;
  visitas: ComercioParaVisitar[];
}

export const obtenerMiResumen = (): Promise<ResumenDelPreventista> => pedir('/preventistas/mi-resumen');
