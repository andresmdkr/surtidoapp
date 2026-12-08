import { Icono } from './Icono';

/** Marca del sistema (SurtidoAPP): cubo sobre fondo oscuro + nombre. */
export function Logo({ conNombre = true }: { conNombre?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-[30px] shrink-0 items-center justify-center rounded-[8px] bg-oscuro text-white">
        <Icono nombre="stock" tamano={18} grosor={2} />
      </div>
      {conNombre && (
        <span className="text-[17px] leading-none font-semibold tracking-[-0.02em]">
          Surtido<span className="text-acento">APP</span>
        </span>
      )}
    </div>
  );
}
