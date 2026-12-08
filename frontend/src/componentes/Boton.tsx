import type { ButtonHTMLAttributes } from 'react';

type Variante = 'primario' | 'secundario' | 'fantasma' | 'exito';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  /** Muestra "cargando" y bloquea el botón (por ejemplo, mientras se envía un formulario). */
  cargando?: boolean;
  anchoCompleto?: boolean;
}

const VARIANTES: Record<Variante, string> = {
  primario: 'bg-oscuro text-white hover:bg-oscuro-hover disabled:hover:bg-oscuro',
  secundario: 'border border-borde-2 bg-superficie text-tinta shadow-suave hover:bg-suave-2',
  fantasma: 'bg-transparent text-tinta-2 hover:bg-suave',
  // Acción que cierra algo bien hecho (por ejemplo, marcar una entrega): verde, bien visible.
  exito: 'bg-exito text-white shadow-suave hover:brightness-95',
};

export function Boton({ variante = 'primario', cargando = false, anchoCompleto, className = '', children, disabled, type = 'button', ...resto }: Props) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-chico px-4 text-[14px] lg:h-10 lg:text-[13px] font-semibold transition duration-150 active:scale-[0.98] disabled:active:scale-100 disabled:opacity-60 ${VARIANTES[variante]} ${anchoCompleto ? 'w-full' : ''} ${className}`}
      {...resto}
    >
      {cargando && (
        <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
}
