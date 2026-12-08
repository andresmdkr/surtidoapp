import { forwardRef, useId, type SelectHTMLAttributes } from 'react';

interface Props extends SelectHTMLAttributes<HTMLSelectElement> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: string;
  /** Oculta la etiqueta visualmente (sigue disponible para lectores de pantalla). */
  etiquetaOculta?: boolean;
}

const CLASES =
  'h-11 w-full appearance-none rounded-chico border bg-superficie bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9 pl-3 text-[15px] lg:h-10 lg:text-[13.5px] text-tinta transition-colors focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 disabled:bg-suave-2 disabled:text-apagado';
const FLECHA = "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236B7079' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]";

/** Lista desplegable con etiqueta y mensaje de error accesibles. */
export const Selector = forwardRef<HTMLSelectElement, Props>(function Selector(
  { etiqueta, error, ayuda, etiquetaOculta, id, className = '', children, ...resto },
  ref,
) {
  const idAuto = useId();
  const idCampo = id ?? idAuto;
  const idMensaje = `${idCampo}-mensaje`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={idCampo} className={etiquetaOculta ? 'sr-only' : 'text-[12.5px] font-semibold text-tinta-2'}>
        {etiqueta}
      </label>
      <select
        ref={ref}
        id={idCampo}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idMensaje : undefined}
        className={`${CLASES} ${FLECHA} ${error ? 'border-error' : 'border-borde'} ${className}`}
        {...resto}
      >
        {children}
      </select>
      {error ? (
        <p id={idMensaje} role="alert" className="text-[12px] text-error">
          {error}
        </p>
      ) : ayuda ? (
        <p id={idMensaje} className="text-[12px] text-apagado">
          {ayuda}
        </p>
      ) : null}
    </div>
  );
});
