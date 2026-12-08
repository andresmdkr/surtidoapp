import { Link } from 'react-router';
import { Deslizable } from '../Deslizable';
import type { Campana } from '../../api/catalogo';
import { formatearFecha } from '../../utilidades/formato';
import { Icono } from '../Icono';
import { IlustracionDeProducto } from '../IlustracionDeProducto';

/** El porcentaje de la promoción: «−15%» o, si los productos tienen distinto descuento, «−10% a −20%». */
export function textoDeDescuento(c: Pick<Campana, 'descuentoMin' | 'descuentoMax'>): string {
  return c.descuentoMin === c.descuentoMax ? `−${c.descuentoMax}%` : `−${c.descuentoMin}% a −${c.descuentoMax}%`;
}

/**
 * ¿La «imagen» de la promoción es en realidad la foto de su único producto (no tiene afiche propio)? Una foto de producto no
 * puede llenar la tarjeta como un afiche: se vería un recorte gigante. Se muestra entera, a un costado.
 */
const esFotoDeProducto = (c: Campana): boolean => c.cantidadProductos === 1 && c.imagenUrl !== null && c.fotos.includes(c.imagenUrl);

/** La imagen de una promoción: su afiche; si no tiene, un mosaico con fotos de sus productos. */
function Afiche({ campana }: { campana: Campana }) {
  if (esFotoDeProducto(campana)) {
    return (
      <div className="size-full bg-oscuro">
        <div className="absolute inset-y-2.5 right-2.5 flex w-[44%] items-center justify-center rounded-[12px] bg-white p-1.5">
          <img src={campana.imagenUrl!} alt="" loading="lazy" className="size-full object-contain" />
        </div>
      </div>
    );
  }
  if (campana.imagenUrl) return <img src={campana.imagenUrl} alt="" loading="lazy" className="size-full object-cover" />;
  if (campana.fotos.length > 0) {
    return (
      <div className="grid size-full grid-cols-2 gap-px bg-borde-2">
        {campana.fotos.slice(0, 4).map((foto, i) => (
          <div key={i} className="flex items-center justify-center bg-suave p-1">
            <img src={foto} alt="" loading="lazy" className="size-full object-contain" />
          </div>
        ))}
      </div>
    );
  }
  // Promoción de un solo producto sin foto: su ilustración (el título de la promoción es el nombre del producto).
  if (campana.cantidadProductos === 1) return <IlustracionDeProducto nombre={campana.titulo} />;
  return (
    <div className="flex size-full items-center justify-center bg-error-fondo text-error">
      <Icono nombre="oferta" tamano={44} grosor={1.6} />
    </div>
  );
}

/**
 * Las promociones vigentes como tarjetas con su afiche, el descuento y hasta cuándo rigen. Tocar una lleva al catálogo
 * con solo los productos de esa promoción.
 */
export function CarruselDeCampanas({ campanas }: { campanas: Campana[] }) {
  if (campanas.length === 0) return null;
  return (
    <Deslizable etiqueta="Promociones vigentes" className="-mx-4 scroll-pl-4 gap-3 px-4 pb-2 lg:mx-0 lg:scroll-pl-0 lg:px-0">
      {campanas.map((c) => (
        <li key={c.clave} className="w-[268px] shrink-0 snap-start sm:w-[300px]">
          <Link
            to={`/catalogo?campana=${encodeURIComponent(c.clave)}`}
            aria-label={`Promoción: ${c.titulo}`}
            className="group relative block aspect-[16/9] overflow-hidden rounded-[18px] bg-suave text-white no-underline shadow-suave transition active:scale-[0.99] hover:text-white"
          >
            <Afiche campana={c} />
            {!esFotoDeProducto(c) && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/75 to-transparent" />}
            <span className="absolute top-2.5 left-2.5 rounded-[6px] bg-acento px-2 py-1 text-[12px] leading-none font-bold tracking-wide text-white">{textoDeDescuento(c)}</span>
            <span className={`absolute bottom-2.5 left-3 flex flex-col ${esFotoDeProducto(c) ? 'right-[50%]' : 'right-3'}`}>
              <span className={`text-[15px] leading-tight font-bold ${esFotoDeProducto(c) ? 'line-clamp-3' : 'line-clamp-2'}`}>{c.titulo}</span>
              <span className="text-[11.5px] opacity-90">
                {c.cantidadProductos > 1 ? `${c.cantidadProductos} productos · ` : ''}hasta el {formatearFecha(c.hasta)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </Deslizable>
  );
}
