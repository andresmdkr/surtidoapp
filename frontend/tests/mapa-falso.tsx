import type { MarcadorMapa } from '../src/componentes/MapaGoogle';

interface Props {
  marcadores: MarcadorMapa[];
  seleccionado?: string | number | null;
  salida?: { latitud: number; longitud: number } | null;
  onSeleccionar?: (id: string | number) => void;
  onMover?: (id: string | number, latitud: number, longitud: number) => void;
  salidaArrastrable?: boolean;
  onMoverSalida?: (latitud: number, longitud: number) => void;
  onTocarMapa?: (latitud: number, longitud: number) => void;
}

/** Reemplazo del mapa de Google para las pruebas: muestra los pines como una lista y deja tocarlos o moverlos. */
export function MapaGoogleFalso({ marcadores, seleccionado, salida, onSeleccionar, onMover, salidaArrastrable, onMoverSalida, onTocarMapa }: Props) {
  return (
    <div role="application" aria-label="Mapa">
      <ul aria-label="Pines del mapa">
        {marcadores.map((m) => (
          <li key={m.id} data-color={m.color} data-glifo={m.glifo ?? ''} data-seleccionado={seleccionado === m.id ? 'true' : 'false'}>
            <button type="button" onClick={() => onSeleccionar?.(m.id)}>
              Pin {m.titulo}
            </button>
            {m.glifo && <span>glifo {m.glifo}</span>}
            {m.arrastrable && (
              <button type="button" onClick={() => onMover?.(m.id, -31.6, -68.6)}>
                Mover el pin de {m.titulo}
              </button>
            )}
          </li>
        ))}
        {salida && <li>Pin del depósito</li>}
      </ul>
      {salida && salidaArrastrable && (
        <button type="button" onClick={() => onMoverSalida?.(-31.54, -68.55)}>
          Mover el depósito
        </button>
      )}
      <button type="button" onClick={() => onTocarMapa?.(-31.7, -68.7)}>
        Tocar el mapa
      </button>
    </div>
  );
}
