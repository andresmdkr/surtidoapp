import type { ReactNode } from 'react';
import { Icono, type NombreIcono } from './Icono';

type Tipo = 'error' | 'exito' | 'info' | 'aviso';

const ESTILOS: Record<Tipo, { caja: string; icono: NombreIcono }> = {
  error: { caja: 'bg-error-fondo text-[#a3262b]', icono: 'alerta' },
  exito: { caja: 'bg-exito-fondo text-exito', icono: 'check' },
  info: { caja: 'bg-acento-fondo text-acento-tinta', icono: 'info' },
  aviso: { caja: 'bg-aviso-fondo text-[#8a5610]', icono: 'alerta' },
};

/** `accion`: un botón o enlace que se muestra a la derecha del mensaje (por ejemplo «Ver PDF»); en pantallas angostas pasa debajo, para no apretar el texto. */
export function Alerta({ tipo = 'info', children, accion }: { tipo?: Tipo; children: ReactNode; accion?: ReactNode }) {
  const { caja, icono } = ESTILOS[tipo];
  return (
    <div role={tipo === 'error' ? 'alert' : 'status'} className={`flex flex-wrap items-start gap-x-2.5 gap-y-2 rounded-chico px-3 py-2.5 text-[13px] leading-snug sm:flex-nowrap ${caja}`}>
      <Icono nombre={icono} tamano={16} className="mt-px shrink-0" />
      <div className="min-w-0 flex-1 basis-[calc(100%-1.75rem)] [overflow-wrap:anywhere] sm:basis-0">{children}</div>
      {accion && <div className="w-full shrink-0 pl-[26px] sm:w-auto sm:self-center sm:pl-0">{accion}</div>}
    </div>
  );
}
