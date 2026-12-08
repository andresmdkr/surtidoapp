interface Props {
  /** Variación en porcentaje (puede ser negativa). null = no hay con qué comparar. */
  pct: number | null | undefined;
  /** Con qué se compara, en gris al lado: «vs mes anterior al día 24». */
  contexto?: string;
  /** Si subir es malo (por ejemplo, la deuda), los colores se invierten. */
  subirEsMalo?: boolean;
}

/**
 * Una variación con color y flecha, para leerla de un vistazo: verde y ▲ si mejoró, rojo y ▼ si empeoró, gris si no cambió.
 * El número va en una «píldora» de color y la aclaración (con qué se compara) en gris.
 */
export function Variacion({ pct, contexto, subirEsMalo = false }: Props) {
  if (pct === null || pct === undefined) return null;
  const sube = pct > 0;
  const baja = pct < 0;
  const bueno = subirEsMalo ? baja : sube;
  const malo = subirEsMalo ? sube : baja;
  const colores = bueno ? 'bg-exito-fondo text-exito' : malo ? 'bg-error-fondo text-error' : 'bg-suave text-tinta-3';
  const numero = String(pct).replace('.', ',');
  const texto = `${sube ? '▲ +' : baja ? '▼ ' : '= '}${numero} %`;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span title={sube ? 'Subió' : baja ? 'Bajó' : 'Sin cambios'} className={`inline-flex items-center rounded-full px-1.5 py-px text-[11.5px] font-semibold ${colores}`}>
        {texto}
      </span>
      {contexto && <span className="text-apagado">{contexto}</span>}
    </span>
  );
}
