import { useState, type ReactNode } from 'react';
import { Boton } from '../Boton';
import { Icono } from '../Icono';
import { Modal } from '../Modal';
import { useEsMovil } from '../../utilidades/useEsMovil';

interface Props {
  etiqueta: string;
  placeholder: string;
  valor: string;
  onCambio: (valor: string) => void;
  /** Las listas desplegables y casillas de filtro. En celular van dentro de una hoja que se abre con un botón. */
  filtros?: ReactNode;
  /** Cuántos filtros distintos del valor por defecto hay aplicados (se muestra sobre el botón). */
  filtrosActivos?: number;
  onLimpiar?: () => void;
  /** La acción principal (botón «Nuevo»): a la derecha en computadora, flotante en celular. */
  accion?: ReactNode;
}

/**
 * Barra de búsqueda con sus filtros. En computadora los filtros quedan en línea; en celular queda solo el buscador
 * con un botón «Filtros» (con el número de filtros aplicados) que abre una hoja desde abajo, como en las apps.
 */
export function BuscadorYFiltros({ etiqueta, placeholder, valor, onCambio, filtros, filtrosActivos = 0, onLimpiar, accion }: Props) {
  const esMovil = useEsMovil();
  const [abierto, setAbierto] = useState(false);
  const id = `buscar-${etiqueta.replace(/\W+/g, '-').toLowerCase()}`;

  const buscador = (
    <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
      <label htmlFor={id} className="sr-only">
        {etiqueta}
      </label>
      <Icono nombre="buscar" tamano={16} grosor={2} className="pointer-events-none absolute top-[13px] left-3 text-apagado" />
      <input
        id={id}
        type="search"
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        placeholder={placeholder}
        className="h-11 w-full rounded-chico border border-borde bg-suave-2 pr-3 pl-[38px] text-[14.5px] focus:border-acento focus:bg-superficie focus:outline-none focus:ring-3 focus:ring-acento/15 md:h-10 md:bg-superficie md:text-[13.5px]"
      />
    </div>
  );

  if (!esMovil) {
    return (
      <div className="flex flex-wrap items-end gap-3">
        {buscador}
        {filtros}
        {accion}
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2.5">
        {buscador}
        {filtros && (
          <button
            type="button"
            onClick={() => setAbierto(true)}
            aria-label={filtrosActivos > 0 ? `Filtros (${filtrosActivos} aplicados)` : 'Filtros'}
            aria-haspopup="dialog"
            className={`relative flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-chico border px-3.5 text-[14px] font-semibold ${filtrosActivos > 0 ? 'border-acento bg-acento-fondo text-acento-tinta' : 'border-borde bg-superficie text-tinta'}`}
          >
            <Icono nombre="filtro" tamano={17} />
            Filtros
            {filtrosActivos > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-acento text-[11px] text-white">{filtrosActivos}</span>}
          </button>
        )}
      </div>
      {accion}
      {abierto && (
        <Modal titulo="Filtros" onCerrar={() => setAbierto(false)} ancho={520}>
          <div className="flex flex-col gap-4 [&>div]:!w-full">{filtros}</div>
          <div className="flex gap-2.5 border-t border-linea pt-4">
            {onLimpiar && (
              <Boton variante="secundario" className="flex-1" onClick={onLimpiar}>
                Limpiar
              </Boton>
            )}
            <Boton className="flex-[2]" onClick={() => setAbierto(false)}>
              Ver resultados
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
