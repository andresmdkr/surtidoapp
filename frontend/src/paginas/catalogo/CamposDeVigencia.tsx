import { Campo } from '../../componentes/Campo';
import { sumarDiasAFecha } from '../../utilidades/dias';

const DURACIONES = [
  { dias: 6, etiqueta: '1 semana' },
  { dias: 14, etiqueta: '15 días' },
  { dias: 29, etiqueta: '30 días' },
] as const;

interface Props {
  desde: string;
  hasta: string;
  hoy: string;
  errorDesde?: string | undefined;
  errorHasta?: string | undefined;
  onDesde: (fecha: string) => void;
  onHasta: (fecha: string) => void;
}

/** Fechas de inicio y fin de una oferta, con atajos de duración (el que coincide con las fechas queda resaltado). */
export function CamposDeVigencia({ desde, hasta, hoy, errorDesde, errorHasta, onDesde, onHasta }: Props) {
  return (
    <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
      <legend className="mb-1 text-[12.5px] font-semibold text-tinta-2">Vigencia</legend>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => onDesde(e.target.value)} error={errorDesde} atajoHoy={() => onDesde(hoy)} />
        <Campo etiqueta="Hasta (inclusive)" type="date" value={hasta} onChange={(e) => onHasta(e.target.value)} error={errorHasta} atajoHoy={() => onHasta(hoy)} />
      </div>
      <div role="group" aria-label="Duración" className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-apagado">Durante:</span>
        {DURACIONES.map((d) => {
          const elegida = Boolean(desde) && hasta === sumarDiasAFecha(desde, d.dias);
          return (
            <button
              key={d.dias}
              type="button"
              aria-pressed={elegida}
              onClick={() => onHasta(sumarDiasAFecha(desde || hoy, d.dias))}
              className={`h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${elegida ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
            >
              {d.etiqueta}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
