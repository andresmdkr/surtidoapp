import { urlMapa, urlTelefono, urlWhatsapp } from '../utilidades/contacto';
import { Icono } from './Icono';

const ENLACE = 'inline-flex items-center gap-1.5 font-semibold text-acento no-underline hover:underline';
// Los teléfonos se usan con el dedo y de pie: letra más grande y área para tocar más cómoda.
// Variante de ficha de datos: sigue siendo un enlace de color, pero más calmo y del mismo tamaño que el resto de los datos.
const ENLACE_DISCRETO = 'inline-flex items-start gap-1.5 font-medium text-enlace no-underline transition-colors hover:text-enlace-hover hover:underline';
const TAM_DISCRETO = 'text-[13.5px]';
const TAM_DISCRETO_GRANDE = 'text-[15px] lg:text-[13.5px]';
const ENLACE_TELEFONO = `${ENLACE} min-h-9 text-[14.5px] lg:min-h-0 lg:text-[13.5px]`;
const ENLACE_TELEFONO_GRANDE = `${ENLACE} min-h-10 text-[16px] lg:min-h-0 lg:text-[14px]`;

/** Logo de WhatsApp (verde de la marca). */
export function IconoWhatsapp({ tamano = 18 }: { tamano?: number }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="#25D366" aria-hidden="true" className="shrink-0">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

/** Dirección que al tocarla se abre en Google Maps. */
export function EnlaceMapa({ direccion, className = '', discreto = false, grande = false }: { direccion: string; className?: string; discreto?: boolean; /** Más grande en el celular (pantalla del repartidor). */ grande?: boolean }) {
  return (
    <a href={urlMapa(direccion)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${direccion} en Google Maps`} className={`${discreto ? `${ENLACE_DISCRETO} ${grande ? `${TAM_DISCRETO_GRANDE} min-h-9 lg:min-h-0` : TAM_DISCRETO}` : ENLACE} ${className}`}>
      <Icono nombre="ubicacion" tamano={14} grosor={2} className={`shrink-0 ${discreto ? 'mt-[3px]' : ''}`} />
      <span className="min-w-0 text-left break-words">{direccion}</span>
    </a>
  );
}

/** Dirección que al tocarla marca el comercio en el mapa de la misma pantalla (sin salir de ahí). */
export function DireccionEnMapa({ direccion, onTocar, activa = false }: { direccion: string; onTocar: () => void; activa?: boolean }) {
  return (
    <button
      type="button"
      onClick={onTocar}
      aria-label={`Ver ${direccion} en el mapa`}
      aria-pressed={activa}
      className={`${ENLACE} min-h-9 cursor-pointer border-0 bg-transparent p-0 text-left text-[15px] lg:min-h-0 lg:text-[13.5px] ${activa ? 'underline' : ''}`}
    >
      <Icono nombre="ubicacion" tamano={16} grosor={2} className="shrink-0" />
      <span>{direccion}</span>
    </button>
  );
}

/** Teléfono: el número abre WhatsApp y «Llamar» abre el marcador. Si el número no sirve para WhatsApp, solo se puede llamar. */
export function EnlaceTelefono({ telefono, className = '', grande = false, discreto = false }: { telefono: string; className?: string; discreto?: boolean; /** Más grande en el celular (para la pantalla del repartidor, que se usa de pie y con el dedo). */ grande?: boolean }) {
  const whatsapp = urlWhatsapp(telefono);
  const estilo = grande ? ENLACE_TELEFONO_GRANDE : ENLACE_TELEFONO;
  if (discreto) {
    // Ficha de datos: el número se lee como texto y, al lado, dos botones redondos con su ícono (WhatsApp y llamar).
    const boton = 'flex size-10 shrink-0 items-center justify-center rounded-full border border-borde-2 bg-superficie text-enlace no-underline shadow-suave transition duration-150 hover:border-enlace active:scale-95 lg:size-8';
    return (
      <span className={`inline-flex max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1.5 ${className}`}>
        <span className={`min-w-0 font-medium break-words text-tinta ${grande ? TAM_DISCRETO_GRANDE : TAM_DISCRETO}`}>{telefono}</span>
        <span className="inline-flex shrink-0 gap-2">
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Escribir por WhatsApp al ${telefono}`} title="Escribir por WhatsApp" className={boton}>
              <IconoWhatsapp tamano={grande ? 20 : 18} />
            </a>
          )}
          <a href={urlTelefono(telefono)} aria-label={`Llamar al ${telefono}`} title="Llamar" className={boton}>
            <Icono nombre="telefono" tamano={grande ? 18 : 16} grosor={2} />
          </a>
        </span>
      </span>
    );
  }
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-4 gap-y-1 ${className}`}>
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Escribir por WhatsApp al ${telefono}`} className={estilo}>
          <IconoWhatsapp tamano={grande ? 20 : 18} />
          <span>{telefono}</span>
        </a>
      )}
      <a href={urlTelefono(telefono)} aria-label={`Llamar al ${telefono}`} className={estilo}>
        <Icono nombre="telefono" tamano={grande ? 17 : 16} grosor={2} className="shrink-0" />
        <span>{whatsapp ? 'Llamar' : telefono}</span>
      </a>
    </span>
  );
}

/** Email que al tocarlo abre la app de correo. */
export function EnlaceEmail({ email, discreto = false }: { email: string; discreto?: boolean }) {
  return (
    <a href={`mailto:${email}`} className={discreto ? `${ENLACE_DISCRETO} ${TAM_DISCRETO} break-all text-right` : ENLACE}>
      {email}
    </a>
  );
}
