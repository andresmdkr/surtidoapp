import { useEffect, useState } from 'react';
import { Boton } from '../Boton';
import { Icono } from '../Icono';
import { useEsMovil } from '../../utilidades/useEsMovil';

interface Props {
  /** Qué hace, por ejemplo «Nuevo comercio». Es el nombre accesible del botón. */
  texto: string;
  onClick: () => void;
}

/**
 * Acción principal de la pantalla. En computadora es el botón de siempre; en celular es un botón redondo flotante
 * abajo a la derecha (sobre la barra de navegación), al alcance del pulgar, con el texto al lado.
 */
export function BotonFlotante({ texto, onClick }: Props) {
  const esMovil = useEsMovil();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!esMovil) return;
    // Se esconde al bajar por la pantalla y vuelve al subir (o al llegar arriba), para no tapar lo que se está leyendo.
    let ultimo = window.scrollY;
    const alDesplazar = (): void => {
      const y = window.scrollY;
      if (y < 80 || y < ultimo - 6) setVisible(true);
      else if (y > ultimo + 6) setVisible(false);
      ultimo = y;
    };
    window.addEventListener('scroll', alDesplazar, { passive: true });
    return () => window.removeEventListener('scroll', alDesplazar);
  }, [esMovil]);

  if (!esMovil) {
    return (
      <Boton onClick={onClick}>
        <Icono nombre="mas" tamano={14} grosor={2.2} />
        {texto}
      </Boton>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={texto}
      tabIndex={visible ? 0 : -1}
      className={`fixed right-4 bottom-[calc(74px+env(safe-area-inset-bottom))] z-20 flex h-[52px] cursor-pointer items-center gap-2 rounded-full border-0 bg-oscuro px-5 text-[14.5px] font-semibold text-white shadow-[0_8px_24px_rgba(14,26,43,0.35)] transition duration-200 active:bg-oscuro-hover ${visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`}
    >
      <Icono nombre="mas" tamano={18} grosor={2.4} />
      {texto.split(' ')[0]}
    </button>
  );
}
