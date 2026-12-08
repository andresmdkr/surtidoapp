import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { contarNoLeidas, listarNotificaciones, marcarLeida, marcarTodasLeidas, type Notificacion } from '../api/notificaciones';
import { Icono } from '../componentes/Icono';
import { formatearFechaHora } from '../utilidades/formato';

/** Campana de la cabecera: contador de avisos sin leer y la lista de los últimos. */
export function Campana() {
  const [abierta, setAbierta] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const navegar = useNavigate();
  const cliente = useQueryClient();

  // El contador también se consulta cada tanto, por si la conexión en tiempo real se cortó.
  const contador = useQuery({ queryKey: ['notificaciones', 'contador'], queryFn: contarNoLeidas, refetchInterval: 60_000 });
  const lista = useQuery({ queryKey: ['notificaciones', 'lista'], queryFn: () => listarNotificaciones({ limite: 10 }), enabled: abierta });
  const refrescar = (): Promise<void> => cliente.invalidateQueries({ queryKey: ['notificaciones'] });
  const leer = useMutation({ mutationFn: marcarLeida, onSuccess: refrescar });
  const leerTodas = useMutation({ mutationFn: marcarTodasLeidas, onSuccess: refrescar });

  useEffect(() => {
    if (!abierta) return;
    const alTeclear = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAbierta(false);
    };
    const alTocarAfuera = (e: MouseEvent): void => {
      if (contenedor.current && !contenedor.current.contains(e.target as Node)) setAbierta(false);
    };
    document.addEventListener('keydown', alTeclear);
    document.addEventListener('mousedown', alTocarAfuera);
    return () => {
      document.removeEventListener('keydown', alTeclear);
      document.removeEventListener('mousedown', alTocarAfuera);
    };
  }, [abierta]);

  const sinLeer = contador.data?.noLeidas ?? 0;
  const abrir = (n: Notificacion): void => {
    if (!n.leida) leer.mutate(n.id);
    setAbierta(false);
    if (n.link) navegar(n.link);
  };

  return (
    <div ref={contenedor} className="relative">
      <button
        type="button"
        aria-label={sinLeer > 0 ? `Notificaciones, ${sinLeer} sin leer` : 'Notificaciones'}
        aria-expanded={abierta}
        aria-haspopup="true"
        onClick={() => setAbierta((v) => !v)}
        className="relative flex h-[37px] w-[38px] items-center justify-center rounded-[10px] border border-borde bg-superficie text-tinta hover:bg-suave-2"
      >
        <Icono nombre="campana" tamano={16} />
        {sinLeer > 0 && (
          <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-1 text-[10.5px] font-semibold text-white">
            {sinLeer > 99 ? '99+' : sinLeer}
          </span>
        )}
      </button>

      {abierta && (
        <section aria-label="Notificaciones" className="anim-popover absolute top-[44px] right-0 z-40 flex max-h-[70vh] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[14px] border border-borde-2 bg-superficie shadow-destacada">
          <header className="flex items-center justify-between border-b border-linea px-4 py-3">
            <h2 className="m-0 text-[14px] font-semibold">Notificaciones</h2>
            <button type="button" disabled={sinLeer === 0 || leerTodas.isPending} onClick={() => leerTodas.mutate()} className="border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento disabled:text-apagado">
              Marcar todas como leídas
            </button>
          </header>
          <ul className="m-0 flex list-none flex-col overflow-y-auto p-0">
            {lista.isLoading && <li className="px-4 py-6 text-center text-[13px] text-apagado">Cargando…</li>}
            {lista.data?.datos.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-apagado">No tenés notificaciones.</li>}
            {lista.data?.datos.map((n) => (
              <li key={n.id} className="border-b border-linea-2 last:border-b-0">
                <button type="button" onClick={() => abrir(n)} className={`flex w-full cursor-pointer items-start gap-3 border-0 px-4 py-3 text-left hover:bg-suave-2 ${n.leida ? 'bg-transparent' : 'bg-acento-fondo/40'}`}>
                  <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${n.leida ? 'bg-transparent' : 'bg-acento'}`} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={`text-[13px] ${n.leida ? 'font-medium' : 'font-semibold'}`}>{n.titulo}</span>
                    {n.mensaje && <span className="text-[12px] text-tinta-3">{n.mensaje}</span>}
                    <span className="text-[11.5px] text-apagado">{formatearFechaHora(n.creadoEn)}</span>
                    {!n.leida && <span className="sr-only">Sin leer</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
