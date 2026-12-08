import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { listarComercios, type Comercio } from '../api/comercios';
import { useDebounce } from '../utilidades/useDebounce';
import { formatearMoneda } from '../utilidades/formato';
import { Icono } from './Icono';

interface Props {
  etiqueta?: string;
  /** Comercio elegido (o null). */
  valor: Comercio | null;
  onElegir: (comercio: Comercio | null) => void;
  error?: string | undefined;
}

/**
 * Un solo campo para elegir comercio: al tocarlo se despliega la lista y, si se escribe, se filtra ahí mismo.
 * Reemplaza al par «buscador + lista» (más claro y cómodo en el celular).
 */
export function SelectorComercio({ etiqueta = 'Comercio', valor, onElegir, error }: Props) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const cierre = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const buscar = useDebounce(texto.trim(), 200);
  const comercios = useQuery({
    queryKey: ['comercios', 'selector-lista', buscar],
    queryFn: () => listarComercios({ buscar: buscar || undefined, limite: 30, estado: 'activos', orden: 'nombre' }),
    enabled: abierto,
  });

  const elegir = (c: Comercio): void => {
    onElegir(c);
    setAbierto(false);
    setTexto('');
  };

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12.5px] font-semibold text-tinta-2">
        {etiqueta}
      </label>
      <div className="relative">
        <input
          ref={entrada}
          id={id}
          role="combobox"
          aria-expanded={abierto}
          aria-controls={`${id}-lista`}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          placeholder={valor ? valor.nombre : 'Elegí un comercio'}
          value={abierto ? texto : (valor?.nombre ?? '')}
          onFocus={() => {
            clearTimeout(cierre.current);
            setAbierto(true);
          }}
          onClick={() => {
            clearTimeout(cierre.current);
            setAbierto(true);
          }}
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierto(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && abierto) {
              e.stopPropagation();
              setAbierto(false);
              setTexto('');
            }
          }}
          onBlur={() => {
            cierre.current = setTimeout(() => setAbierto(false), 150);
          }}
          className={`h-11 w-full rounded-chico border bg-superficie pr-10 pl-3 text-[15px] text-tinta placeholder:text-apagado/70 transition-colors focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px] ${valor && !abierto ? 'font-medium' : ''} ${error ? 'border-error' : 'border-borde'}`}
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-apagado">
          <Icono nombre={abierto ? 'buscar' : 'derecha'} tamano={15} className={abierto ? '' : 'rotate-90'} />
        </span>
      </div>
      {abierto && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          aria-label="Comercios"
          className="absolute top-full right-0 left-0 z-20 m-0 mt-1 flex max-h-60 list-none flex-col overflow-y-auto rounded-chico border border-borde bg-superficie p-1 shadow-destacada"
        >
          {comercios.isLoading && <li className="px-3 py-2.5 text-[13px] text-apagado">Buscando…</li>}
          {comercios.data?.datos.length === 0 && <li className="px-3 py-2.5 text-[13px] text-apagado">No hay comercios con ese nombre.</li>}
          {comercios.data?.datos.map((c) => (
            <li key={c.id} role="option" aria-selected={valor?.id === c.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(c)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-[7px] border-0 px-3 py-2 text-left text-[15px] lg:min-h-9 lg:text-[13.5px] ${valor?.id === c.id ? 'bg-acento-fondo font-semibold' : 'bg-transparent hover:bg-suave'}`}
              >
                <span className="min-w-0 truncate">{c.nombre}</span>
                {c.cuenta && Number(c.cuenta.saldo) > 0 && <span className="shrink-0 text-[12.5px] text-error">debe {formatearMoneda(c.cuenta.saldo)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}
    </div>
  );
}
