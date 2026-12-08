import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { listarCatalogo, listarProductos } from '../api/catalogo';
import { listarComercios } from '../api/comercios';
import { listarPedidos } from '../api/pedidos';
import { useAuth } from '../auth/ContextoAuth';
import { Icono } from '../componentes/Icono';
import { useDebounce } from '../utilidades/useDebounce';
import { formatearMoneda } from '../utilidades/formato';

interface Resultado {
  clave: string;
  grupo: 'Pedidos' | 'Comercios' | 'Productos';
  titulo: string;
  detalle: string;
  destino: string;
}

const MIN_CARACTERES = 2;

/**
 * Buscador global (atajo Ctrl K / ⌘ K): busca pedidos, comercios y productos a la vez y lleva a la pantalla elegida.
 * Cada persona busca solo lo que puede ver: un comercio, sus pedidos y el catálogo; el personal, además, los comercios.
 */
export function BuscadorGlobal() {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [activo, setActivo] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);
  const anterior = useRef<HTMLElement | null>(null);
  const idLista = useId();
  const navegar = useNavigate();
  const { tiene, perfil } = useAuth();
  const termino = useDebounce(texto.trim(), 250);
  const habilitado = abierto && termino.length >= MIN_CARACTERES;
  const esComercio = perfil?.rol === 'comercio';

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAbierto((v) => !v);
      }
    };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, []);

  useEffect(() => {
    if (!abierto) return;
    anterior.current = document.activeElement as HTMLElement | null;
    entrada.current?.focus();
    return () => anterior.current?.focus?.();
  }, [abierto]);

  const pedidos = useQuery({ queryKey: ['buscador', 'pedidos', termino], queryFn: () => listarPedidos({ buscar: termino, limite: 4 }), enabled: habilitado && (tiene('pedidos:ver_todos') || tiene('pedidos:ver_propios') || tiene('pedidos:ver_cartera')) });
  const comercios = useQuery({ queryKey: ['buscador', 'comercios', termino], queryFn: () => listarComercios({ buscar: termino, limite: 4, estado: 'activos' }), enabled: habilitado && tiene('comercios:ver') });
  const productos = useQuery({
    queryKey: ['buscador', 'productos', esComercio, termino],
    queryFn: async (): Promise<{ id: number; nombre: string; codigo: string | null; precio: string }[]> =>
      (esComercio ? await listarCatalogo({ buscar: termino, limite: 4 }) : await listarProductos({ buscar: termino, limite: 4, estado: 'activos' })).datos,
    enabled: habilitado && tiene('productos:ver'),
  });

  const resultados = useMemo<Resultado[]>(() => {
    if (!habilitado) return [];
    return [
      ...(pedidos.data?.datos.map((p): Resultado => ({ clave: `p${p.id}`, grupo: 'Pedidos', titulo: `Pedido #${p.numero}`, detalle: `${p.comercio.nombre} · ${formatearMoneda(p.total)}`, destino: `/pedidos/${p.id}` })) ?? []),
      ...(comercios.data?.datos.map((c): Resultado => ({ clave: `c${c.id}`, grupo: 'Comercios', titulo: c.nombre, detalle: c.zona?.nombre ?? 'Sin zona', destino: `/comercios/${c.id}` })) ?? []),
      ...(productos.data?.map((p): Resultado => ({ clave: `r${p.id}`, grupo: 'Productos', titulo: p.nombre, detalle: [p.codigo, formatearMoneda(p.precio)].filter(Boolean).join(' · '), destino: esComercio ? `/catalogo?buscar=${encodeURIComponent(p.nombre)}` : `/catalogo?producto=${p.id}` })) ?? []),
    ];
  }, [habilitado, esComercio, pedidos.data, comercios.data, productos.data]);

  const cargando = habilitado && (pedidos.isFetching || comercios.isFetching || productos.isFetching);
  const cerrar = (): void => {
    setAbierto(false);
    setTexto('');
    setActivo(0);
  };
  const ir = (r: Resultado): void => {
    cerrar();
    navegar(r.destino);
  };

  const alTeclear = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cerrar();
    } else if (e.key === 'ArrowDown' && resultados.length > 0) {
      e.preventDefault();
      setActivo((a) => (a + 1) % resultados.length);
    } else if (e.key === 'ArrowUp' && resultados.length > 0) {
      e.preventDefault();
      setActivo((a) => (a - 1 + resultados.length) % resultados.length);
    } else if (e.key === 'Enter' && resultados[activo]) {
      e.preventDefault();
      ir(resultados[activo]!);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Buscar pedidos, comercios y productos"
        className="relative box-border hidden h-[37px] w-[330px] cursor-pointer items-center rounded-[10px] border border-borde bg-superficie pr-11 pl-[34px] text-left text-[13px] text-apagado hover:bg-suave-2 md:flex"
      >
        <Icono nombre="buscar" tamano={15} grosor={2} className="pointer-events-none absolute top-[11px] left-3" />
        Buscar pedidos, comercios, productos
        <span aria-hidden="true" className="absolute top-[9px] right-[9px] rounded-[5px] border border-borde px-[5px] py-px text-[11px]">Ctrl K</span>
      </button>
      <button type="button" onClick={() => setAbierto(true)} aria-label="Buscar" className="flex h-[37px] w-[38px] items-center justify-center rounded-[10px] border border-borde bg-superficie text-tinta hover:bg-suave-2 md:hidden">
        <Icono nombre="buscar" tamano={16} />
      </button>

      {abierto &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[10vh]" onKeyDown={alTeclear}>
            <button type="button" tabIndex={-1} aria-label="Cerrar búsqueda" onClick={cerrar} className="modal-fondo absolute inset-0 cursor-default bg-[rgba(40,46,58,0.38)]" />
            <div role="dialog" aria-modal="true" aria-label="Buscador" className="anim-popover relative flex max-h-[70vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[14px] border border-borde-2 bg-superficie shadow-destacada">
              <div className="flex items-center gap-2.5 border-b border-linea px-4">
                <Icono nombre="buscar" tamano={16} grosor={2} className="text-apagado" />
                <input
                  ref={entrada}
                  role="combobox"
                  aria-expanded={resultados.length > 0}
                  aria-controls={idLista}
                  aria-activedescendant={resultados[activo] ? `${idLista}-${resultados[activo]!.clave}` : undefined}
                  aria-label="Buscar"
                  placeholder="Buscar pedidos, comercios, productos…"
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    setActivo(0);
                  }}
                  className="h-12 flex-1 border-0 bg-transparent text-[14px] outline-none placeholder:text-apagado"
                />
                <kbd className="rounded-[5px] border border-borde px-1.5 py-px text-[11px] text-apagado">Esc</kbd>
              </div>
              <div className="overflow-y-auto">
                {texto.trim().length < MIN_CARACTERES && <p className="m-0 px-4 py-6 text-center text-[13px] text-apagado">Escribí al menos {MIN_CARACTERES} letras o un número de pedido.</p>}
                {habilitado && !cargando && resultados.length === 0 && <p className="m-0 px-4 py-6 text-center text-[13px] text-apagado">No encontramos nada para “{termino}”.</p>}
                <ul id={idLista} role="listbox" aria-label="Resultados" className="m-0 list-none p-0">
                  {resultados.map((r, i) => (
                    <li key={r.clave} id={`${idLista}-${r.clave}`} role="option" aria-selected={i === activo}>
                      {(i === 0 || resultados[i - 1]!.grupo !== r.grupo) && <div className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">{r.grupo}</div>}
                      <button type="button" tabIndex={-1} onMouseEnter={() => setActivo(i)} onClick={() => ir(r)} className={`flex w-full cursor-pointer flex-col items-start gap-0.5 border-0 px-4 py-2 text-left ${i === activo ? 'bg-acento-fondo' : 'bg-transparent'}`}>
                        <span className="text-[13.5px] font-semibold">{r.titulo}</span>
                        <span className="text-[12px] text-apagado">{r.detalle}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
