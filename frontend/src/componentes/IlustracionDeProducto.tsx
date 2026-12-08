import type { ReactNode } from 'react';
import { colorDe, medidaDe, primeraPalabra, tipoDeEnvase, type ColorDeEnvase, type Envase } from '../utilidades/envase';

/**
 * El dibujo de cada envase, sobre un lienzo de 120 × 120. Son formas simples de SVG (rectángulos y trazos) pintadas con
 * los colores del producto. `etiqueta` dice dónde va el rectángulo blanco con el nombre.
 */
interface Dibujo {
  etiqueta: { x: number; y: number; ancho: number; alto: number };
  formas: (color: ColorDeEnvase) => ReactNode;
}

const DIBUJOS: Record<Envase, Dibujo> = {
  botella: {
    etiqueta: { x: 42, y: 58, ancho: 36, alto: 30 },
    formas: (c) => (
      <>
        <rect x="52" y="12" width="16" height="9" rx="2.5" fill={c.oscuro} />
        {/* Cuello angosto que se abre hacia el cuerpo. */}
        <path d="M54 21h12v9c0 7 12 10 12 22v47a8 8 0 0 1-8 8H50a8 8 0 0 1-8-8V52c0-12 12-15 12-22z" fill={c.principal} />
      </>
    ),
  },
  lata: {
    etiqueta: { x: 38, y: 44, ancho: 44, alto: 34 },
    formas: (c) => (
      <>
        <rect x="38" y="20" width="44" height="82" rx="9" fill={c.principal} />
        <rect x="42" y="16" width="36" height="7" rx="3.5" fill={c.oscuro} />
        <rect x="42" y="99" width="36" height="6" rx="3" fill={c.oscuro} />
      </>
    ),
  },
  carton: {
    etiqueta: { x: 40, y: 54, ancho: 40, alto: 32 },
    formas: (c) => (
      <>
        {/* Techo a dos aguas, como el de un cartón de jugo o de vino. */}
        <path d="M40 34 52 16h16l12 18z" fill={c.oscuro} />
        <rect x="40" y="34" width="40" height="72" rx="3" fill={c.principal} />
      </>
    ),
  },
  paquete: {
    etiqueta: { x: 37, y: 42, ancho: 46, alto: 38 },
    formas: (c) => (
      <>
        <rect x="33" y="18" width="54" height="88" rx="7" fill={c.principal} />
        {/* Los dos sellos del paquete, arriba y abajo. */}
        <rect x="33" y="18" width="54" height="9" rx="4" fill={c.oscuro} />
        <rect x="33" y="97" width="54" height="9" rx="4" fill={c.oscuro} />
      </>
    ),
  },
  caja: {
    etiqueta: { x: 32, y: 56, ancho: 44, alto: 32 },
    formas: (c) => (
      <>
        {/* Una caja vista de costado: la tapa, el frente y el lateral. */}
        <path d="M26 44 38 28h56L82 44z" fill={c.oscuro} />
        <rect x="26" y="44" width="56" height="58" rx="3" fill={c.principal} />
        <path d="M82 44 94 28v58l-12 16z" fill={c.oscuro} opacity="0.75" />
      </>
    ),
  },
};

interface Props {
  /** Nombre del producto: de ahí salen el envase, la medida y el color. */
  nombre: string;
  /** Escribe en la etiqueta la primera palabra del nombre y la medida. Solo para tamaños grandes: en una miniatura no se llegaría a leer. */
  conTexto?: boolean;
}

/**
 * Ilustración de un producto que no tiene foto: su envase (botella, lata, cartón, paquete o caja) con un color propio.
 * Reemplaza al recuadro gris con un ícono. Ocupa todo el recuadro donde se la ponga.
 */
export function IlustracionDeProducto({ nombre, conTexto = false }: Props) {
  const color = colorDe(nombre);
  const { etiqueta, formas } = DIBUJOS[tipoDeEnvase(nombre)];
  const centroX = etiqueta.x + etiqueta.ancho / 2;
  const centroY = etiqueta.y + etiqueta.alto / 2;
  const palabra = primeraPalabra(nombre);
  const medida = medidaDe(nombre);
  // La letra se achica si la palabra es larga, para que entre en la etiqueta.
  const tamanoLetra = Math.min(10, (etiqueta.ancho - 5) / (Math.max(1, palabra.length) * 0.58));

  return (
    <span aria-hidden="true" className="flex size-full items-center justify-center" style={{ backgroundColor: color.fondo }}>
      <svg viewBox="0 0 120 120" className="size-[82%]">
        {formas(color)}
        <rect x={etiqueta.x} y={etiqueta.y} width={etiqueta.ancho} height={etiqueta.alto} rx="2" fill="#ffffff" opacity="0.94" />
        {conTexto ? (
          <>
            <text x={centroX} y={medida ? centroY - 1 : centroY + 3} textAnchor="middle" fontSize={tamanoLetra} fontWeight="700" fill={color.oscuro}>
              {palabra}
            </text>
            {medida && (
              <text x={centroX} y={centroY + 9} textAnchor="middle" fontSize="7" fontWeight="500" fill="#5b616b">
                {medida}
              </text>
            )}
          </>
        ) : (
          <>
            {/* En chico, dos rayitas que hacen de texto. */}
            <rect x={centroX - 10} y={centroY - 5} width="20" height="4" rx="2" fill={color.principal} opacity="0.7" />
            <rect x={centroX - 6} y={centroY + 3} width="12" height="3" rx="1.5" fill="#c9cdd3" />
          </>
        )}
      </svg>
    </span>
  );
}

/** La imagen de un producto: su foto si tiene; si no, su ilustración. `recortar` hace que la foto llene el recuadro (miniaturas). */
export function ImagenDeProducto({ url, nombre, conTexto = false, recortar = false }: { url: string | null; nombre: string; conTexto?: boolean; recortar?: boolean }) {
  if (url) return <img src={url} alt="" loading="lazy" className={`size-full ${recortar ? 'object-cover' : 'object-contain'}`} />;
  return <IlustracionDeProducto nombre={nombre} conTexto={conTexto} />;
}
