import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icono } from '../Icono';
import { iniciales } from '../../utilidades/formato';

/** Lista de filas al estilo de las apps de celular: de borde a borde, separadas por una línea fina. */
export function ListaMovil({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <ul aria-label={etiqueta} className="m-0 -mx-4 flex list-none flex-col p-0">
      {children}
    </ul>
  );
}

/** Círculo con las iniciales (comercios, usuarios, distribuidoras). */
export function Avatar({ nombre, tono = 'suave' }: { nombre: string; tono?: 'suave' | 'acento' | 'oscuro' }) {
  const clases = tono === 'oscuro' ? 'bg-oscuro text-white' : tono === 'acento' ? 'bg-acento-fondo text-acento-tinta' : 'bg-suave text-tinta-2';
  return (
    <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${clases}`}>
      {iniciales(nombre)}
    </span>
  );
}

interface Props {
  /** Lo que ocupa el lado izquierdo (avatar, miniatura, fecha…). */
  inicio?: ReactNode;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** Insignias o textos de estado debajo del subtítulo. */
  etiquetas?: ReactNode;
  /** Dato principal del lado derecho (importe, cantidad). */
  final?: ReactNode;
  finalDetalle?: ReactNode;
  /** Si lleva a otra pantalla: la fila entera es un enlace. */
  a?: string;
  /** Si abre algo en la misma pantalla (hoja, formulario): la fila entera es un botón. */
  onClick?: () => void;
  /** Nombre accesible de la fila cuando el contenido no alcanza. */
  ariaLabel?: string;
}

/**
 * Fila de una lista de celular: dato principal a la izquierda, importe o estado a la derecha y una flecha si se puede
 * entrar. Toda la fila se toca (alto mínimo de 64 px), no solo un botón chico.
 */
export function FilaMovil({ inicio, titulo, subtitulo, etiquetas, final, finalDetalle, a, onClick, ariaLabel }: Props) {
  const contenido = (
    <>
      {inicio}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-[15px] leading-tight font-semibold break-words text-tinta">{titulo}</span>
        {subtitulo && <span className="truncate text-[12.5px] leading-snug text-apagado">{subtitulo}</span>}
        {etiquetas && <span className="mt-1 flex flex-wrap items-center gap-1.5">{etiquetas}</span>}
      </span>
      {(final || finalDetalle) && (
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
          {final && <span className="text-[14.5px] font-semibold text-tinta">{final}</span>}
          {finalDetalle && <span className="text-[11.5px] text-apagado">{finalDetalle}</span>}
        </span>
      )}
      {(a || onClick) && <Icono nombre="derecha" tamano={16} grosor={2} className="shrink-0 text-apagado/70" />}
    </>
  );
  const clases = 'flex min-h-[64px] w-full items-center gap-3 border-0 border-b border-linea-2 bg-transparent px-4 py-2.5 text-left no-underline active:bg-suave-2';
  return (
    <li>
      {a ? (
        <Link to={a} aria-label={ariaLabel} className={`${clases} text-tinta hover:text-tinta`}>
          {contenido}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} aria-label={ariaLabel} className={`${clases} cursor-pointer font-[inherit]`}>
          {contenido}
        </button>
      ) : (
        <div aria-label={ariaLabel} className={clases}>
          {contenido}
        </div>
      )}
    </li>
  );
}
