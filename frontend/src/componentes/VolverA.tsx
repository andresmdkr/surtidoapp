import { Link } from 'react-router';
import { Icono } from './Icono';

/** «Volver» a la pantalla anterior: letra grande y un área cómoda para tocar con el dedo. */
export function VolverA({ a, texto }: { a: string; texto: string }) {
  return (
    <Link to={a} aria-label={`Volver a ${texto}`} className="-mb-2 -ml-1 inline-flex min-h-11 w-fit items-center gap-1 rounded-chico pr-3 text-[16px] font-semibold text-acento no-underline hover:underline lg:min-h-8 lg:text-[14px]">
      <Icono nombre="atras" tamano={22} grosor={2.2} className="shrink-0" />
      {texto}
    </Link>
  );
}
