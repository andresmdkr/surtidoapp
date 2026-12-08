import { formatearMillones } from '../utilidades/formato';

export interface Barra {
  etiqueta: string;
  valor: number;
  /** Texto accesible/tooltip, por ejemplo "Octubre: $1.200.000". */
  descripcion: string;
  destacada?: boolean;
  /** Barra elegida por la persona (solo en gráficos interactivos). */
  seleccionada?: boolean;
  /** No se puede elegir (por ejemplo, un mes que todavía no llegó). */
  deshabilitada?: boolean;
}

interface Props {
  barras: Barra[];
  alto?: number;
  titulo: string;
  /** Si se indica, cada barra es un botón: tocarla la elige (y volver a tocarla la suelta). */
  onSeleccionar?: (indice: number) => void;
}

/**
 * Gráfico de barras redondeadas (como el del mockup). Es una lista de barras con CSS: accesible, sin librerías y
 * con la altura proporcional al valor máximo. Cada barra tiene su valor como texto para lectores de pantalla.
 */
export function GraficoBarras({ barras, alto = 150, titulo, onSeleccionar }: Props) {
  const maximo = Math.max(1, ...barras.map((b) => b.valor));
  // Con muchas barras los importes de arriba se pisan entre sí: se muestran solo hasta 12 (un año por mes).
  // Con más, el importe de cada barra se ve al pasar el mouse por encima (el `title` de cada una).
  const mostrarValores = barras.length <= 12;
  return (
    <ul aria-label={titulo} className="m-0 flex list-none items-end gap-1.5 p-0 sm:gap-2.5" style={{ height: alto + 34 }}>
      {barras.map((b, i) => {
        const color = b.seleccionada ? 'bg-acento' : b.destacada && !onSeleccionar ? 'bg-acento' : b.destacada ? 'bg-[#8fa8ee]' : 'bg-[#cfd9f6]';
        const contenido = (
          <>
            {mostrarValores && <span aria-hidden="true" className="hidden text-[10.5px] text-apagado sm:block">{b.valor > 0 ? formatearMillones(b.valor) : ''}</span>}
            <span aria-hidden="true" className={`w-full max-w-[34px] rounded-t-[8px] transition-colors ${color} ${onSeleccionar && !b.deshabilitada && !b.seleccionada ? 'group-hover:bg-[#8fa8ee]' : ''}`} style={{ height: Math.max(b.valor > 0 ? 4 : 2, (b.valor / maximo) * alto) }} />
            <span aria-hidden="true" className={`text-[11px] ${b.seleccionada ? 'font-semibold text-tinta' : 'text-apagado'}`}>{b.etiqueta}</span>
          </>
        );
        return (
          <li key={b.etiqueta} title={b.descripcion} className="flex min-w-0 flex-1 flex-col items-center justify-end">
            {onSeleccionar ? (
              <button
                type="button"
                disabled={b.deshabilitada}
                aria-pressed={Boolean(b.seleccionada)}
                aria-label={b.descripcion}
                onClick={() => onSeleccionar(i)}
                className="group flex h-full min-h-10 w-full cursor-pointer flex-col items-center justify-end gap-1.5 rounded-chico border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-acento disabled:cursor-default"
              >
                {contenido}
              </button>
            ) : (
              <div className="flex w-full flex-col items-center justify-end gap-1.5">
                <span className="sr-only">{b.descripcion}</span>
                {contenido}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
