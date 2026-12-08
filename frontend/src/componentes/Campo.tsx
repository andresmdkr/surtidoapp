import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { Icono } from './Icono';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: string;
  /** Solo en campos de fecha: muestra un atajo «Hoy» junto a la etiqueta (el calendario del navegador no siempre lo ofrece). */
  atajoHoy?: () => void;
}

const CLASES_INPUT =
  'h-11 w-full rounded-chico border bg-superficie px-3 text-[15px] lg:h-10 lg:text-[13.5px] text-tinta placeholder:text-apagado/70 transition-colors focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 disabled:bg-suave-2 disabled:text-apagado';

/** Campo de formulario con etiqueta, ayuda y mensaje de error accesibles. */
export const Campo = forwardRef<HTMLInputElement, Props>(function Campo(
  { etiqueta, error, ayuda, id, className = '', atajoHoy, ...resto },
  ref,
) {
  const idAuto = useId();
  const idCampo = id ?? idAuto;
  const idMensaje = `${idCampo}-mensaje`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={idCampo} className="text-[12.5px] font-semibold text-tinta-2">
          {etiqueta}
        </label>
        {atajoHoy && (
          <button type="button" onClick={atajoHoy} aria-label={`Poner hoy en «${etiqueta}»`} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento hover:underline">
            Hoy
          </button>
        )}
      </div>
      <input
        ref={ref}
        id={idCampo}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idMensaje : undefined}
        className={`${CLASES_INPUT} ${error ? 'border-error' : 'border-borde'} ${className}`}
        {...resto}
      />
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

/** Campo de contraseña con botón para mostrarla u ocultarla. */
export const CampoPassword = forwardRef<HTMLInputElement, Omit<Props, 'type'>>(function CampoPassword(
  { etiqueta, error, ayuda, id, className = '', ...resto },
  ref,
) {
  const idAuto = useId();
  const idCampo = id ?? idAuto;
  const idMensaje = `${idCampo}-mensaje`;
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={idCampo} className="text-[12.5px] font-semibold text-tinta-2">
        {etiqueta}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={idCampo}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idMensaje : undefined}
          className={`${CLASES_INPUT} pr-10 ${error ? 'border-error' : 'border-borde'} ${className}`}
          {...resto}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          className="absolute top-1/2 right-0.5 flex size-10 -translate-y-1/2 lg:right-1.5 lg:size-7 items-center justify-center rounded-md text-apagado hover:bg-suave hover:text-tinta"
        >
          <Icono nombre={visible ? 'ojoTachado' : 'ojo'} tamano={16} />
        </button>
      </div>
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
