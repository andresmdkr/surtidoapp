import { formatearFecha, formatearMoneda } from '../utilidades/formato';

/** Porcentaje que se ahorra con el precio de oferta, redondeado (0 si no hay descuento). */
export function descuentoDe(precioNormal: string | number, precioOferta: string | number): number {
  const normal = Number(precioNormal);
  if (!(normal > 0)) return 0;
  return Math.max(0, Math.round(((normal - Number(precioOferta)) / normal) * 100));
}

/** Sello «-20%» de un producto en oferta. */
export function SelloDescuento({ precioNormal, precio }: { precioNormal: string; precio: string }) {
  const porcentaje = descuentoDe(precioNormal, precio);
  return (
    <span className="inline-flex items-center rounded-[6px] bg-error px-2 py-0.5 text-[12px] font-bold text-white shadow-suave" aria-label={`${porcentaje} por ciento de descuento`}>
      −{porcentaje}%
    </span>
  );
}

interface Props {
  precio: string;
  /** Con oferta vigente: el precio normal, que se muestra tachado. */
  precioNormal?: string | undefined;
  /** Hasta cuándo rige la oferta ('aaaa-mm-dd'). */
  ofertaHasta?: string | undefined;
  /** Tamaño del precio principal. */
  grande?: boolean;
}

/** El precio de un producto: solo, o con el normal tachado, el de oferta destacado y hasta cuándo dura. */
export function PrecioDeProducto({ precio, precioNormal, ofertaHasta, grande = false }: Props) {
  const tamano = grande ? 'text-[22px]' : 'text-[18px]';
  if (!precioNormal) {
    return (
      <div className="flex flex-col">
        <span className={`${tamano} font-semibold tracking-[-0.02em]`}>{formatearMoneda(precio)}</span>
        <span className="text-[11px] text-apagado">IVA incluido</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <span className="text-[12.5px] text-apagado">
        Precio normal <s aria-label={`Precio normal ${formatearMoneda(precioNormal)}`}>{formatearMoneda(precioNormal)}</s>
      </span>
      <span className={`${tamano} font-bold tracking-[-0.02em]`}>
        <span className="sr-only">Precio de oferta </span>
        {formatearMoneda(precio)}
      </span>
      <span className="text-[11px] text-apagado">IVA incluido{ofertaHasta ? <span className="font-semibold text-aviso"> · hasta el {formatearFecha(ofertaHasta)}</span> : null}</span>
    </div>
  );
}
