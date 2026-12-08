import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { listarProductos, type Producto } from '../api/catalogo';
import { describirPresentacion, formatearMoneda } from '../utilidades/formato';
import { useDebounce } from '../utilidades/useDebounce';
import { Icono } from './Icono';

interface Props {
  etiqueta?: string;
  valor: Producto | null;
  onElegir: (producto: Producto) => void;
  error?: string | undefined;
}

/** Un solo campo para elegir un producto activo: al tocarlo se despliega la lista y, si se escribe, se filtra ahí mismo. */
export function SelectorProducto({ etiqueta = 'Producto', valor, onElegir, error }: Props) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const cierre = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const buscar = useDebounce(texto.trim(), 200);
  const productos = useQuery({
    queryKey: ['productos', 'selector-lista', buscar],
    queryFn: () => listarProductos({ buscar: buscar || undefined, limite: 30, estado: 'activos', orden: 'nombre' }),
    enabled: abierto,
  });

  const elegir = (p: Producto): void => {
    onElegir(p);
    setAbierto(false);
    setTexto('');
  };
  const abrir = (): void => {
    clearTimeout(cierre.current);
    setAbierto(true);
  };

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12.5px] font-semibold text-tinta-2">
        {etiqueta}
      </label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          aria-expanded={abierto}
          aria-controls={`${id}-lista`}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          placeholder={valor ? valor.nombre : 'Buscá un producto'}
          value={abierto ? texto : (valor?.nombre ?? '')}
          onFocus={abrir}
          onClick={abrir}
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
          className={`h-11 w-full rounded-chico border bg-superficie pr-10 pl-3 text-[15px] text-tinta placeholder:text-apagado/70 transition-colors focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 ${error ? 'border-error' : 'border-borde'}`}
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-apagado">
          <Icono nombre={abierto ? 'buscar' : 'derecha'} tamano={15} className={abierto ? '' : 'rotate-90'} />
        </span>
      </div>
      {abierto && (
        <ul id={`${id}-lista`} role="listbox" aria-label="Productos" className="absolute top-full right-0 left-0 z-20 m-0 mt-1 flex max-h-60 list-none flex-col overflow-y-auto rounded-chico border border-borde bg-superficie p-1 shadow-destacada">
          {productos.isLoading && <li className="px-3 py-2.5 text-[13px] text-apagado">Buscando…</li>}
          {productos.data?.datos.length === 0 && <li className="px-3 py-2.5 text-[13px] text-apagado">No hay productos con ese nombre.</li>}
          {productos.data?.datos.map((p) => (
            <li key={p.id} role="option" aria-selected={valor?.id === p.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(p)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-[7px] border-0 px-3 py-2 text-left text-[15px] lg:min-h-9 lg:text-[13.5px] ${valor?.id === p.id ? 'bg-acento-fondo text-acento-tinta' : 'bg-transparent text-tinta hover:bg-suave-2'}`}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{p.nombre}</span>
                  <span className="text-[11.5px] text-apagado">{describirPresentacion(p.unidadVenta, p.unidadesPorBulto)}</span>
                </span>
                <span className="shrink-0 text-[12.5px] text-tinta-3">{formatearMoneda(p.precio)}</span>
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
