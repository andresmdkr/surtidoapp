import { useState, type ReactNode } from 'react';

const prefijo = 'consejo-visto:';

function yaVisto(clave: string): boolean {
  try {
    return localStorage.getItem(prefijo + clave) === '1';
  } catch {
    return false;
  }
}

/**
 * Un consejo que se muestra hasta que la persona toca «Entendido»; después no vuelve a aparecer en ese dispositivo.
 * Sirve para explicaciones que ayudan la primera vez pero estorban cada vez que se entra a la pantalla.
 */
export function ConsejoUnaVez({ clave, children }: { clave: string; children: ReactNode }) {
  const [visto, setVisto] = useState(() => yaVisto(clave));
  if (visto) return null;
  const cerrar = (): void => {
    try {
      localStorage.setItem(prefijo + clave, '1');
    } catch {
      /* sin almacenamiento: se oculta solo por esta visita */
    }
    setVisto(true);
  };
  return (
    <p className="m-0 flex items-start gap-3 rounded-chico bg-acento-fondo px-3 py-2 text-[13px] leading-snug text-acento-tinta">
      <span className="flex-1">{children}</span>
      <button type="button" onClick={cerrar} className="min-h-8 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento-tinta underline">
        Entendido
      </button>
    </p>
  );
}

/** Una advertencia chica, de una línea, sin caja: para lo que conviene saber pero no pide hacer nada ahora. */
export function NotaChica({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 text-[12.5px] leading-snug text-aviso">
      <span aria-hidden="true" className="mt-[5px] size-1.5 shrink-0 rounded-full bg-aviso" />
      <span>{children}</span>
    </p>
  );
}
