import { Link } from 'react-router';
import type { ParadaDeReparto } from '../../../api/mapas';
import { Boton } from '../../../componentes/Boton';
import { Icono } from '../../../componentes/Icono';
import { formatearMoneda } from '../../../utilidades/formato';

/** En qué está el recorrido, en una sola línea chica: en pausa (amarillo) o en marcha (verde). Lo que se puede hacer lo dicen los botones. */
export function EstadoDelRecorrido({ enMarcha, enPausa }: { enMarcha: boolean; enPausa: boolean }) {
  if (enPausa) {
    return (
      <span role="status" className="flex w-fit items-center gap-2 rounded-full bg-aviso-fondo px-3 py-1.5 text-[12.5px] font-semibold text-aviso">
        <Icono nombre="pausa" tamano={14} className="shrink-0" />
        <span>Recorrido en pausa: no se avisa a los comercios que siguen.</span>
      </span>
    );
  }
  if (!enMarcha) return null;
  return (
    <span role="status" className="flex w-fit items-center gap-2 rounded-full bg-exito-fondo px-3 py-1.5 text-[12.5px] font-semibold text-exito" title="Para cambiar el orden o quitar un comercio, pausá el recorrido.">
      <span aria-hidden="true" className="relative flex size-2 shrink-0">
        <span className="anim-onda absolute inset-0 rounded-full bg-exito" />
        <span className="relative size-2 rounded-full bg-exito" />
      </span>
      <span>Recorrido en marcha</span>
    </span>
  );
}

interface PropsOrden {
  enMarcha: boolean;
  enPausa: boolean;
  /** Hay más de una parada para ordenar antes de empezar. */
  puedeOrdenarAntes: boolean;
  /** Hay más de una parada en camino para ordenar en la pausa. */
  puedeOrdenarEnPausa: boolean;
  editandoOrden: boolean;
  hayOrdenManual: boolean;
  ordenandoDesdeAqui: boolean;
  reordenandoDesdeAqui: boolean;
  onAlternarEdicion: () => void;
  onDesdeDondeEstoy: () => void;
  onOrdenSugerido: () => void;
  onReordenarDesdeAqui: () => void;
}

/** Botones para cambiar el orden: antes de empezar («Cambiar el orden») o con el recorrido en pausa («Reordenar desde donde estoy»). */
export function ControlesDeOrden({ enMarcha, enPausa, puedeOrdenarAntes, puedeOrdenarEnPausa, editandoOrden, hayOrdenManual, ordenandoDesdeAqui, reordenandoDesdeAqui, onAlternarEdicion, onDesdeDondeEstoy, onOrdenSugerido, onReordenarDesdeAqui }: PropsOrden) {
  return (
    <>
      {!enMarcha && puedeOrdenarAntes && (
        <div className="flex flex-col gap-2">
          <Boton variante="secundario" className="h-12 lg:h-10" aria-pressed={editandoOrden} onClick={onAlternarEdicion}>
            <Icono nombre={editandoOrden ? 'check' : 'menu'} tamano={17} grosor={2.2} />
            {editandoOrden ? 'Listo con el orden' : 'Cambiar el orden'}
          </Boton>
          {editandoOrden && (
            <div className="flex gap-2">
              <Boton variante="secundario" className="h-11 flex-1" cargando={ordenandoDesdeAqui} onClick={onDesdeDondeEstoy}>
                <Icono nombre="ubicacion" tamano={16} />
                Desde donde estoy
              </Boton>
              {hayOrdenManual && (
                <Boton variante="secundario" className="h-11 flex-1" onClick={onOrdenSugerido}>
                  Orden sugerido
                </Boton>
              )}
            </div>
          )}
        </div>
      )}
      {enPausa && puedeOrdenarEnPausa && (
        <Boton variante="secundario" className="h-12 lg:h-10" cargando={reordenandoDesdeAqui} onClick={onReordenarDesdeAqui}>
          <Icono nombre="ubicacion" tamano={17} />
          Reordenar desde donde estoy
        </Boton>
      )}
    </>
  );
}

/** Lo ya entregado en el día. */
export function EntregadosDelDia({ entregadas }: { entregadas: ParadaDeReparto[] }) {
  if (entregadas.length === 0) return null;
  return (
    <section aria-label="Entregados hoy" className="flex flex-col gap-1">
      <h2 className="m-0 text-[14px] font-semibold text-exito">Entregados ({entregadas.length})</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {entregadas.map((p) => (
          <li key={p.pedidoId} className="flex items-center gap-3 border-t border-linea-2 py-2.5 opacity-80">
            <span aria-hidden="true" className="anim-check flex size-6 shrink-0 items-center justify-center rounded-full bg-exito text-[12px] font-bold text-white">
              ✓
            </span>
            <Link to={`/pedidos/${p.pedidoId}`} className="min-w-0 flex-1 text-[16.5px] font-semibold text-tinta no-underline hover:text-acento lg:text-[13.5px] lg:font-medium">
              {p.comercio.nombre}
              <span className="block text-[13px] font-normal text-apagado lg:text-[12px]">Pedido #{p.numero}</span>
            </Link>
            <span className="text-[16.5px] font-bold lg:text-[13px] lg:font-semibold">{formatearMoneda(p.total)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
