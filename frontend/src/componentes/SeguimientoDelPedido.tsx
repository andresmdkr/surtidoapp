import { useQuery } from '@tanstack/react-query';
import { obtenerSeguimientoDePedido, type SeguimientoDePedido } from '../api/mapas';

const MAX_PUNTOS = 9;

function Camioncito({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 24" width="34" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M2 4h16v13H2z" fill="currentColor" fillOpacity="0.14" />
      <path d="M18 8h6l5 5v4h-11z" fill="currentColor" fillOpacity="0.14" />
      <circle cx="8" cy="19" r="2.6" fill="var(--color-superficie)" />
      <circle cx="23" cy="19" r="2.6" fill="var(--color-superficie)" />
    </svg>
  );
}

function Local({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3 10l1.5-5h15L21 10M4 10v10h16V10M3 10h18M10 20v-5h4v5" />
    </svg>
  );
}

/** El mensaje y el color de cada situación: verde mientras avanza, amarillo en pausa o si no sale. */
function describir(s: SeguimientoDePedido, esComercio: boolean): { titulo: string; detalle: string; tono: 'verde' | 'amarillo' } {
  const de = esComercio ? 'la tuya' : 'este pedido';
  if (s.situacion === 'no_sale') {
    return {
      titulo: esComercio ? 'Tu pedido no sale por ahora' : 'Este pedido no salió a reparto',
      detalle: `${s.motivo ?? 'Salió del recorrido.'} ${esComercio ? 'Te avisamos cuando salga.' : 'Vuelve a quedar por repartir.'}`,
      tono: 'amarillo',
    };
  }
  if (s.situacion === 'en_pausa') {
    return {
      titulo: 'El reparto está en pausa',
      detalle: s.paradasAntes === 0 ? `El repartidor hizo una pausa y retoma en breve. Sos la próxima entrega.` : `El repartidor hizo una pausa y retoma en breve. Antes de ${de} ${s.paradasAntes === 1 ? 'falta 1 parada' : `faltan ${s.paradasAntes} paradas`}.`,
      tono: 'amarillo',
    };
  }
  if (s.situacion === 'proximo') {
    return {
      titulo: esComercio ? 'Sos la próxima entrega' : 'Es la próxima entrega',
      detalle: esComercio ? 'El repartidor va hacia tu local. Tené a alguien para recibirlo.' : 'El repartidor va hacia el local.',
      tono: 'verde',
    };
  }
  return {
    titulo: esComercio ? 'Tu pedido está en camino' : 'El pedido está en camino',
    detalle: s.paradasAntes === 1 ? `Falta 1 parada antes de ${de}.` : `Faltan ${s.paradasAntes} paradas antes de ${de}.`,
    tono: 'verde',
  };
}

/**
 * Seguimiento del pedido que salió a repartir: un camioncito sobre una línea con las paradas hasta la de este pedido. La
 * línea se pinta de verde a medida que se acerca; en pausa o si el pedido no sale, se pone en amarillo y lo explica. No
 * muestra nombres ni datos de los otros comercios: solo cuántas paradas faltan.
 */
export function SeguimientoDelPedido({ pedidoId, esComercio }: { pedidoId: number; esComercio: boolean }) {
  const seguimiento = useQuery({
    queryKey: ['pedido', pedidoId, 'seguimiento'],
    queryFn: () => obtenerSeguimientoDePedido(pedidoId),
    // Se actualiza solo mientras el reparto está en marcha.
    refetchInterval: (q) => (q.state.data && ['en_camino', 'proximo', 'en_pausa'].includes(q.state.data.situacion) ? 15_000 : false),
  });
  const s = seguimiento.data;
  if (!s || s.situacion === 'sin_reparto' || s.situacion === 'entregado') return null;

  const { titulo, detalle, tono } = describir(s, esComercio);
  const amarillo = tono === 'amarillo';
  const noSale = s.situacion === 'no_sale';
  // Puntos del camino: las entregas ya hechas, las que faltan antes y la de este pedido (el último).
  const total = s.entregadas + s.paradasAntes + 1;
  const avance = noSale || total <= 1 ? 0 : s.entregadas / (total - 1);
  const puntos = Math.max(2, Math.min(total, MAX_PUNTOS));
  const colorLinea = amarillo ? 'bg-aviso' : 'bg-exito';

  return (
    <section
      aria-label="Seguimiento de la entrega"
      className={`flex flex-col gap-3 rounded-tarjeta border p-4 lg:p-5 ${amarillo ? 'border-aviso/40 bg-aviso-fondo' : 'border-exito/30 bg-exito-fondo'}`}
    >
      <div>
        <h2 className={`m-0 text-[15px] font-semibold ${amarillo ? 'text-[#8a5300]' : 'text-exito'}`}>{titulo}</h2>
        <p className="m-0 mt-0.5 text-[13.5px] text-tinta-2">{detalle}</p>
      </div>
      {!noSale && (
        <div role="img" aria-label={`${s.entregadas} de ${total - 1} paradas anteriores entregadas`} className="relative mx-3 mt-1 h-14">
          {/* La línea del camino y lo recorrido. */}
          <div className="absolute inset-x-0 bottom-3 h-1 rounded-full bg-borde-2" />
          <div className={`absolute bottom-3 left-0 h-1 rounded-full transition-[width] duration-700 ease-out ${colorLinea}`} style={{ width: `${avance * 100}%` }} />
          {/* Las paradas. */}
          {Array.from({ length: puntos }, (_, i) => {
            const posicion = puntos === 1 ? 0 : i / (puntos - 1);
            const ultimo = i === puntos - 1;
            const hecho = posicion <= avance + 0.0001;
            return (
              <span
                key={i}
                className={`absolute bottom-[7px] flex -translate-x-1/2 items-center justify-center rounded-full border-2 transition-colors duration-700 ${ultimo ? 'size-[18px] translate-y-[3px]' : 'size-3'} ${hecho ? `${amarillo ? 'border-aviso bg-aviso' : 'border-exito bg-exito'}` : 'border-borde-2 bg-superficie'}`}
                style={{ left: `${posicion * 100}%` }}
              >
                {ultimo && <Local className={hecho ? 'text-white' : 'text-apagado'} />}
              </span>
            );
          })}
          {/* El camión, sobre la línea, en el punto por el que va. */}
          <span className={`absolute top-0 -translate-x-1/2 transition-[left] duration-700 ease-out ${amarillo ? 'text-aviso' : 'text-exito'}`} style={{ left: `${avance * 100}%` }}>
            <Camioncito />
          </span>
        </div>
      )}
    </section>
  );
}
