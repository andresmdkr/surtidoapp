import { pedir } from './cliente';

export interface Zona {
  id: number;
  nombre: string;
  /** Días de entrega ISO: 1 = lunes … 7 = domingo. */
  diasEntrega: number[];
  /** Primer día de reparto posterior a hoy ('aaaa-mm-dd'). */
  proximaEntrega: string | null;
  cantidadComercios: number;
}

export interface DatosZona {
  nombre: string;
  diasEntrega: number[];
}

export const listarZonas = (): Promise<Zona[]> => pedir('/zonas');
export const crearZona = (datos: DatosZona): Promise<Zona> => pedir('/zonas', { metodo: 'POST', cuerpo: datos });
export const editarZona = (id: number, datos: DatosZona): Promise<Zona> => pedir(`/zonas/${id}`, { metodo: 'PUT', cuerpo: datos });
export const eliminarZona = (id: number): Promise<void> => pedir(`/zonas/${id}`, { metodo: 'DELETE' });
