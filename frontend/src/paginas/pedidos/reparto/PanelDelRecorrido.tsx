import { Boton } from '../../../componentes/Boton';
import { Icono } from '../../../componentes/Icono';

interface Props {
  entregadas: number;
  /** Pedidos preparados que quedan (los del recorrido y los que quedaron afuera). */
  preparadas: number;
  /** Pedidos que van en el recorrido. */
  enRecorrido: number;
  /** Paradas con lugar en el mapa (con más de una se muestran los kilómetros). */
  conLugar: number;
  kilometros: number;
  ordenArmadoAMano: boolean;
  enMarcha: boolean;
  enPausa: boolean;
  abriendoMapas: boolean;
  iniciando: boolean;
  pausando: boolean;
  onEmpezar: () => void;
  onPausar: () => void;
  onTerminar: () => void;
}

/** Barra de acciones del repartidor (fija abajo en el celular): avance del día, iniciar o seguir, pausar y terminar. */
export function PanelDelRecorrido({ entregadas, preparadas, enRecorrido, conLugar, kilometros, ordenArmadoAMano, enMarcha, enPausa, abriendoMapas, iniciando, pausando, onEmpezar, onPausar, onTerminar }: Props) {
  const total = entregadas + preparadas;
  const porcentaje = Math.round((entregadas / total) * 100);
  return (
    <div className="fixed inset-x-0 bottom-[calc(59px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 border-t border-linea bg-superficie px-4 py-3 shadow-[0_-6px_14px_-8px_rgba(0,0,0,0.18)] lg:static lg:rounded-chico lg:border lg:shadow-none">
      {(entregadas > 0 || enMarcha) && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[12.5px] font-semibold text-tinta-2">
            <span>
              {entregadas} de {total} entregados
            </span>
            <span className="text-exito">{porcentaje}%</span>
          </div>
          <div role="progressbar" aria-label="Entregas del día" aria-valuemin={0} aria-valuemax={total} aria-valuenow={entregadas} className="h-1.5 overflow-hidden rounded-full bg-suave">
            <div className="h-full rounded-full bg-exito transition-[width] duration-500 ease-out" style={{ width: `${porcentaje}%` }} />
          </div>
        </div>
      )}
      <span className="text-[13px] text-tinta-3">
        <strong>{enRecorrido}</strong> de {preparadas} {preparadas === 1 ? 'pedido va' : 'pedidos van'} en el recorrido
        {ordenArmadoAMano && !enMarcha && <span className="text-apagado"> · orden armado por vos</span>}
        {conLugar > 1 && <span className="text-apagado"> · unos {kilometros.toFixed(1).replace('.', ',')} km</span>}
      </span>
      <Boton className="h-14 bg-acento! text-[16px] hover:bg-acento-hover! disabled:hover:bg-acento! lg:h-12 lg:text-[14px]" disabled={enRecorrido === 0 || abriendoMapas} cargando={iniciando} onClick={onEmpezar}>
        {!iniciando && <Icono nombre="play" tamano={20} className={enRecorrido > 0 && !abriendoMapas ? 'anim-latido' : ''} />}
        {abriendoMapas ? 'Abriendo Google Maps…' : enPausa ? `Reanudar recorrido (${enRecorrido})` : enMarcha ? `Seguir recorrido (${enRecorrido})` : `Iniciar recorrido (${enRecorrido})`}
      </Boton>
      {enMarcha && (
        <div className="flex gap-2">
          {!enPausa && (
            <Boton variante="secundario" className="h-12 flex-1 border-aviso/40! bg-aviso-fondo! text-aviso shadow-none hover:bg-aviso-fondo! hover:brightness-95 lg:h-10" aria-label="Pausar recorrido" cargando={pausando} onClick={onPausar}>
              <Icono nombre="pausa" tamano={17} />
              Pausar
            </Boton>
          )}
          <Boton variante="secundario" className="h-12 flex-1 border-error/40! bg-error-fondo! text-error shadow-none hover:bg-error-fondo! hover:brightness-95 lg:h-10" aria-label="Terminar recorrido" onClick={onTerminar}>
            <Icono nombre="detener" tamano={16} />
            Terminar
          </Boton>
        </div>
      )}
      {!enMarcha && <span className="text-[12px] text-apagado max-lg:hidden">Se arma el recorrido más corto, se abre Google Maps y se avisa a los comercios del recorrido.</span>}
    </div>
  );
}
