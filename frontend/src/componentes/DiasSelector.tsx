import { DIAS_SEMANA } from '../utilidades/dias';

interface Props {
  valor: number[];
  onCambiar: (dias: number[]) => void;
  error?: string | undefined;
}

/** Elegir los días de la semana de entrega: siete botones que se prenden y se apagan. */
export function DiasSelector({ valor, onCambiar, error }: Props) {
  const alternar = (dia: number): void => onCambiar(valor.includes(dia) ? valor.filter((d) => d !== dia) : [...valor, dia].sort((a, b) => a - b));
  return (
    <div className="flex flex-col gap-1.5">
      <span id="etiqueta-dias" className="text-[12.5px] font-semibold text-tinta-2">
        Días de entrega
      </span>
      <div role="group" aria-labelledby="etiqueta-dias" className="flex flex-wrap gap-1.5">
        {DIAS_SEMANA.map((d) => {
          const activo = valor.includes(d.numero);
          return (
            <button
              key={d.numero}
              type="button"
              aria-pressed={activo}
              aria-label={d.largo}
              onClick={() => alternar(d.numero)}
              className={`size-10 rounded-chico border text-[13px] font-semibold transition-colors ${activo ? 'border-oscuro bg-oscuro text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
            >
              {d.corto}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12px] text-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Los días de entrega de una zona, como chips de solo lectura. */
export function DiasDeEntrega({ dias }: { dias: readonly number[] }) {
  return (
    <ul aria-label="Días de entrega" className="m-0 flex list-none gap-1 p-0">
      {DIAS_SEMANA.map((d) => (
        <li
          key={d.numero}
          title={d.largo}
          className={`flex size-6 items-center justify-center rounded-[6px] text-[10.5px] font-semibold ${dias.includes(d.numero) ? 'bg-oscuro text-white' : 'bg-suave text-apagado/70'}`}
        >
          <span aria-hidden="true">{d.corto}</span>
          <span className="sr-only">
            {d.largo}
            {dias.includes(d.numero) ? ': hay entrega' : ': no hay entrega'}
          </span>
        </li>
      ))}
    </ul>
  );
}
