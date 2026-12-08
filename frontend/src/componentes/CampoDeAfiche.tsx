import { useEffect, useMemo, useRef, useState } from 'react';
import { Boton } from './Boton';
import { Icono } from './Icono';

const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024;

/** Una dirección temporal para mostrar un archivo elegido (se libera sola al cambiarlo o al salir). */
export function useVistaPrevia(archivo: File | null): string | null {
  const url = useMemo(() => (archivo ? URL.createObjectURL(archivo) : null), [archivo]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

interface Props {
  /** El afiche que ya tiene la promoción (si tiene). */
  actual: string | null;
  /** El archivo elegido para reemplazarlo. */
  archivo: File | null;
  /** Se pidió quitar el que tiene. */
  quitar: boolean;
  onElegir: (archivo: File | null) => void;
  onQuitar: (quitar: boolean) => void;
}

/** Elegir (o quitar) el afiche de una promoción, con vista previa. La imagen se sube al guardar. */
export function CampoDeAfiche({ actual, archivo, quitar, onElegir, onQuitar }: Props) {
  const entrada = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const vistaPrevia = useVistaPrevia(archivo);

  const mostrada = vistaPrevia ?? (quitar ? null : actual);
  const elegir = (lista: FileList | null): void => {
    const elegido = lista?.[0];
    if (!elegido) return;
    if (!TIPOS.includes(elegido.type)) return setError('La imagen tiene que ser JPG, PNG o WebP');
    if (elegido.size > MAX_BYTES) return setError('La imagen no puede pesar más de 2 MB');
    setError(null);
    onQuitar(false);
    onElegir(elegido);
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12.5px] font-semibold text-tinta-2">Afiche (imagen)</span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex aspect-[16/9] w-full shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-borde bg-suave text-apagado sm:w-56">
          {mostrada ? <img src={mostrada} alt="Vista previa del afiche" className="size-full object-cover" /> : <Icono nombre="oferta" tamano={30} grosor={1.4} />}
        </div>
        <div className="flex flex-col items-start gap-2">
          <input ref={entrada} type="file" accept={TIPOS.join(',')} className="sr-only" aria-label="Elegir el afiche" onChange={(e) => elegir(e.target.files)} />
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" className="h-9 px-3" onClick={() => entrada.current?.click()}>
              {mostrada ? 'Cambiar el afiche' : 'Subir un afiche'}
            </Boton>
            {mostrada && (
              <Boton
                variante="fantasma"
                className="h-9 px-3"
                onClick={() => {
                  onElegir(null);
                  onQuitar(true);
                  if (entrada.current) entrada.current.value = '';
                }}
              >
                Quitar
              </Boton>
            )}
          </div>
          <span className="text-[12px] text-apagado">Es lo que ve el comercio en su inicio. Mejor apaisada (16:9), JPG, PNG o WebP, hasta 2 MB. Si no ponés ninguna, se arma con las fotos de los productos.</span>
          {error && (
            <p role="alert" className="m-0 text-[12px] text-error">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
