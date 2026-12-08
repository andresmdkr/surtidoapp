import type { ReactNode } from 'react';

type Tono = 'neutro' | 'acento' | 'exito' | 'aviso' | 'error';

const TONOS: Record<Tono, string> = {
  neutro: 'bg-suave text-tinta-2',
  acento: 'bg-acento-fondo text-acento-tinta',
  exito: 'bg-exito-fondo text-exito',
  aviso: 'bg-aviso-fondo text-[#8a5610]',
  error: 'bg-error-fondo text-[#a3262b]',
};

/** Etiqueta chica de estado (stock bajo, inactivo, disponible…). */
export function Insignia({ tono = 'neutro', children }: { tono?: Tono; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-[6px] px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${TONOS[tono]}`}>{children}</span>;
}
