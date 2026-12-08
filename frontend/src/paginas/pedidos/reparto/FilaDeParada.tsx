import { Link } from 'react-router';
import type { ParadaDeReparto } from '../../../api/mapas';
import { Boton } from '../../../componentes/Boton';
import { EnlaceMapa, EnlaceTelefono } from '../../../componentes/Contacto';
import { Icono } from '../../../componentes/Icono';
import { Insignia } from '../../../componentes/Insignia';
import { formatearMoneda } from '../../../utilidades/formato';
import type { useOrdenArrastrable } from '../../../utilidades/useOrdenArrastrable';

interface Props {
  parada: ParadaDeReparto;
  /** Lugar en el recorrido (null si la parada quedó afuera). */
  numero: number | null;
  fecha: string;
  estaFuera: boolean;
  enMarcha: boolean;
  enPausa: boolean;
  /** Flechas y arrastre para ordenar (antes de empezar con «Cambiar el orden», o con el recorrido en pausa). */
  modoOrden: boolean;
  todasAtrasadas: boolean;
  /** El detalle (dirección, teléfono, acciones) está abierto a mano; la próxima siempre se ve completa. */
  expandida: boolean;
  /** Es la parada que se tocó en el mapa. */
  elegida: boolean;
  puedeSubir: boolean;
  puedeBajar: boolean;
  orden: ReturnType<typeof useOrdenArrastrable>;
  onAlternarExpandida: () => void;
  onAlternarIncluida: () => void;
  onMover: (delta: -1 | 1) => void;
  onQuitar: () => void;
  onEntregar: () => void;
}

/** Una parada de la lista del repartidor: compacta, con su detalle plegable y las acciones de cada momento del recorrido. */
export function FilaDeParada({ parada: p, numero, fecha, estaFuera, enMarcha, enPausa, modoOrden, todasAtrasadas, expandida, elegida, puedeSubir, puedeBajar, orden, onAlternarExpandida, onAlternarIncluida, onMover, onQuitar, onEntregar }: Props) {
  const atrasado = p.fechaEntrega !== null && p.fechaEntrega < fecha;
  const proxima = numero === 1 && !estaFuera;
  const abierta = proxima || expandida;
  const idDetalle = `detalle-${p.pedidoId}`;
  const chevron = (
    <button
      type="button"
      onClick={onAlternarExpandida}
      aria-expanded={abierta}
      aria-controls={idDetalle}
      aria-label={abierta ? `Ocultar el detalle de ${p.comercio.nombre}` : `Ver el detalle de ${p.comercio.nombre}`}
      className="flex size-11 shrink-0 cursor-pointer items-center justify-center self-end rounded-full border-0 bg-transparent text-apagado transition-colors active:bg-suave"
    >
      <Icono nombre="derecha" tamano={18} grosor={2.2} className={`transition-transform duration-200 ${abierta ? '-rotate-90' : 'rotate-90'}`} />
    </button>
  );
  return (
    <li
      ref={orden.registrar(p.pedidoId)}
      {...(modoOrden ? orden.propsDe(p.pedidoId) : {})}
      style={modoOrden ? orden.estiloDe(p.pedidoId) : undefined}
      data-arrastrando={orden.arrastrando === p.pedidoId ? 'true' : undefined}
      className={`flex gap-2 lg:gap-3 ${modoOrden ? 'select-none [-webkit-touch-callout:none]' : ''} ${proxima ? 'my-2 rounded-tarjeta border-2 border-aviso/50 bg-aviso-fondo/40 p-3' : 'border-t border-linea-2 py-2.5'} ${estaFuera ? 'opacity-60' : ''} ${elegida && !proxima ? 'bg-acento-fondo/60' : ''}`}
    >
      {!p.salioAReparto ? (
        <label className="-mt-2 -ml-2.5 flex size-11 shrink-0 cursor-pointer items-center justify-center">
          <input type="checkbox" checked={!estaFuera} onChange={onAlternarIncluida} aria-label={`Incluir a ${p.comercio.nombre} en el recorrido`} className="size-6 cursor-pointer accent-acento" />
        </label>
      ) : (
        <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-acento text-[11px] font-bold text-white">
          {numero}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {proxima && <span className="text-[11.5px] font-bold tracking-[0.06em] text-aviso uppercase">{enMarcha ? 'Próxima parada' : 'Primera parada'}</span>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/pedidos/${p.pedidoId}`} className="text-[17px] leading-snug font-bold text-tinta no-underline hover:text-acento lg:text-[14.5px] lg:font-semibold">
            {numero !== null && !estaFuera && <span className="mr-1.5 text-acento">{numero}.</span>}
            {p.comercio.nombre}
          </Link>
          <span className="text-[17px] font-bold lg:text-[13.5px] lg:font-semibold">{formatearMoneda(p.total)}</span>
        </div>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-apagado lg:text-[12px]">
          Pedido #{p.numero}
          {p.comercio.zona ? ` · ${p.comercio.zona}` : ''}
          {atrasado && !todasAtrasadas && <Insignia tono="aviso">Atrasado</Insignia>}
          {enMarcha && !p.salioAReparto && !estaFuera && <Insignia tono="acento">Nuevo</Insignia>}
          {estaFuera && <span>· No va en este recorrido</span>}
        </span>
        {!abierta && p.comercio.direccion && (
          <span className="flex items-center gap-1 text-[13px] text-apagado">
            <Icono nombre="ubicacion" tamano={13} grosor={2} className="shrink-0" />
            <span className="truncate">{p.comercio.direccion}</span>
          </span>
        )}
        {abierta && (
          <div id={idDetalle} className="anim-entra flex flex-col gap-1.5">
            {(p.comercio.direccion || p.comercio.telefono) && (
              <div className="flex flex-col divide-y divide-linea rounded-chico bg-suave-2 px-3 py-1">
                {p.comercio.direccion && (
                  <div className="py-1">
                    <EnlaceMapa discreto grande direccion={p.comercio.direccion} />
                  </div>
                )}
                {p.comercio.telefono && (
                  <div className="py-1">
                    <EnlaceTelefono discreto grande telefono={p.comercio.telefono} />
                  </div>
                )}
              </div>
            )}
            {enPausa && p.salioAReparto && (
              <Boton variante="secundario" className="h-11 text-error" aria-label={`Sacar a ${p.comercio.nombre} del recorrido`} onClick={onQuitar}>
                Sacar del recorrido
              </Boton>
            )}
            <Boton variante="exito" className="h-12 w-full px-3 text-[15px] whitespace-nowrap lg:h-10 lg:w-auto" aria-label={`Marcar como entregado el pedido #${p.numero}`} onClick={onEntregar}>
              <Icono nombre="check" tamano={18} grosor={2.6} />
              Marcar entregado
            </Boton>
          </div>
        )}
        {modoOrden && (
          <div className="flex items-center gap-2 pt-1">
            <Boton variante="secundario" className="h-11 w-11 px-0 text-[18px]" aria-label={`Subir a ${p.comercio.nombre} en el recorrido`} disabled={!puedeSubir} onClick={() => onMover(-1)}>
              ↑
            </Boton>
            <Boton variante="secundario" className="h-11 w-11 px-0 text-[18px]" aria-label={`Bajar a ${p.comercio.nombre} en el recorrido`} disabled={!puedeBajar} onClick={() => onMover(1)}>
              ↓
            </Boton>
            <span className="flex-1" />
            {!proxima && chevron}
          </div>
        )}
      </div>
      {!modoOrden && !proxima && chevron}
    </li>
  );
}
