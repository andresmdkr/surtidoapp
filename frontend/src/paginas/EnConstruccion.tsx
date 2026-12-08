import { Icono, type NombreIcono } from '../componentes/Icono';
import { Encabezado } from '../layout/Encabezado';

/** Pantalla provisoria de las secciones que todavía no están construidas. */
export function EnConstruccion({ titulo, descripcion, icono }: { titulo: string; descripcion: string; icono: NombreIcono }) {
  return (
    <>
      <Encabezado titulo={titulo} subtitulo={descripcion} />
      <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-tarjeta border border-dashed border-borde-2 bg-suave-2 px-6 py-16 text-center">
        <span className="flex size-10 items-center justify-center rounded-[10px] bg-acento-fondo text-acento">
          <Icono nombre={icono} tamano={20} />
        </span>
        <h2 className="m-0 text-[15px] font-semibold">Esta sección todavía no está disponible</h2>
        <p className="m-0 max-w-sm text-[13px] text-tinta-3">La estamos armando. Muy pronto vas a poder usarla desde acá.</p>
      </section>
    </>
  );
}
