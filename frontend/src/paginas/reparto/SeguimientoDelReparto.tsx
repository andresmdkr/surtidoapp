import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { obtenerSeguimientoDelReparto, type PedidoEnSeguimiento, type RecorridoDeRepartidor } from '../../api/mapas';
import { Alerta } from '../../componentes/Alerta';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { Insignia } from '../../componentes/Insignia';
import { hoyArgentina } from '../../utilidades/dias';
import { formatearMoneda } from '../../utilidades/formato';

const ESTADO = {
  en_marcha: { texto: 'En marcha', tarjeta: 'border-exito/40 bg-exito-fondo/50', barra: 'bg-exito', color: 'text-exito' },
  en_pausa: { texto: 'En pausa', tarjeta: 'border-aviso/50 bg-aviso-fondo/60', barra: 'bg-aviso', color: 'text-aviso' },
  termino: { texto: 'Terminó', tarjeta: 'border-borde bg-suave-2', barra: 'bg-exito', color: 'text-tinta-3' },
} as const;

/** Fila de un pedido, con su comercio, zona e importe; lleva al pedido. */
function FilaDePedido({ p, indice, proxima }: { p: PedidoEnSeguimiento; indice?: number; proxima?: boolean }) {
  const entregado = p.estado === 'entregado';
  return (
    <li className="flex items-center gap-3 border-t border-linea-2 py-2.5 first:border-t-0">
      {/* Con repartidor: el número de parada (verde si ya se entregó, naranja si es la próxima). Sin repartidor todavía no hay orden: va un ícono neutro. */}
      <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${entregado ? 'bg-exito text-white' : proxima ? 'bg-aviso text-white' : indice ? 'bg-acento text-white' : 'bg-suave text-tinta-3'}`}>
        {entregado ? '✓' : (indice ?? <Icono nombre="pedidos" tamano={13} grosor={2} />)}
      </span>
      <Link to={`/pedidos/${p.pedidoId}`} className="flex min-w-0 flex-1 flex-col gap-0.5 text-tinta no-underline hover:text-tinta">
        <span className="truncate text-[15px] leading-tight font-semibold lg:text-[13.5px]">{p.comercio.nombre}</span>
        <span className="truncate text-[12.5px] text-apagado">
          Pedido #{p.numero}
          {p.comercio.zona ? ` · ${p.comercio.zona}` : ''}
          {entregado ? ' · Entregado' : proxima ? ' · Próxima parada' : ''}
        </span>
      </Link>
      <span className="shrink-0 text-[14px] font-semibold lg:text-[13px]">{formatearMoneda(p.total)}</span>
    </li>
  );
}

function TarjetaDeRepartidor({ r, abierto, onAlternar }: { r: RecorridoDeRepartidor; abierto: boolean; onAlternar: () => void }) {
  const estilo = ESTADO[r.estado];
  const porcentaje = r.total === 0 ? 0 : Math.round((r.entregados / r.total) * 100);
  const idLista = `pedidos-de-${r.repartidor.id}`;
  return (
    <li className={`flex flex-col rounded-tarjeta border-2 ${estilo.tarjeta}`}>
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={abierto}
        aria-controls={idLista}
        className="flex w-full cursor-pointer flex-col gap-2.5 rounded-tarjeta border-0 bg-transparent p-4 text-left font-[inherit] text-tinta"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-superficie text-tinta-2 shadow-suave">
              <Icono nombre="reparto" tamano={19} />
            </span>
            <span className="truncate text-[17px] font-bold lg:text-[15px]">{r.repartidor.nombre}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className={`flex items-center gap-1.5 text-[13px] font-bold ${estilo.color}`}>
              {r.estado === 'en_marcha' && (
                <span aria-hidden="true" className="relative flex size-2.5">
                  <span className="anim-onda absolute inset-0 rounded-full bg-exito" />
                  <span className="relative size-2.5 rounded-full bg-exito" />
                </span>
              )}
              {r.estado === 'en_pausa' && <Icono nombre="pausa" tamano={14} />}
              {r.estado === 'termino' && <Icono nombre="check" tamano={14} grosor={2.6} />}
              {estilo.texto}
            </span>
            <Icono nombre="derecha" tamano={17} grosor={2.2} className={`text-apagado transition-transform duration-200 ${abierto ? '-rotate-90' : 'rotate-90'}`} />
          </span>
        </span>
        <span className="flex flex-col gap-1">
          <span className="flex items-center justify-between text-[13px] font-semibold text-tinta-2">
            <span>
              {r.entregados} de {r.total} entregados
            </span>
            <span className={estilo.color}>{porcentaje}%</span>
          </span>
          <span role="progressbar" aria-label={`Entregas de ${r.repartidor.nombre}`} aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.entregados} className="h-2 overflow-hidden rounded-full bg-superficie">
            <span className={`block h-full rounded-full transition-[width] duration-500 ease-out ${estilo.barra}`} style={{ width: `${porcentaje}%` }} />
          </span>
        </span>
        {r.proxima ? <span className="text-[13px] text-tinta-3">Próxima parada: <strong className="text-tinta">{r.proxima.comercio}</strong></span> : <span className="text-[13px] text-tinta-3">Entregó todo lo que había salido a repartir.</span>}
      </button>
      {abierto && (
        <div id={idLista} className="anim-entra border-t border-linea px-4 pb-2">
          <ul aria-label={`Pedidos de ${r.repartidor.nombre}`} className="m-0 flex list-none flex-col p-0">
            {r.pedidos.map((p, i) => (
              <FilaDePedido key={p.pedidoId} p={p} indice={i + 1} proxima={r.proxima?.pedidoId === p.pedidoId} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/**
 * Recorrido del día para quien coordina el reparto: si todavía no salió nadie, todos los pedidos para entregar; y si hay
 * repartidores en la calle, quién es cada uno, en verde si está en marcha (con cuántas entregas lleva) o en amarillo si
 * está en pausa. Al tocar a un repartidor se ven los pedidos que está llevando.
 */
export function SeguimientoDelReparto() {
  const fecha = hoyArgentina();
  const seguimiento = useQuery({ queryKey: ['reparto', 'seguimiento', fecha], queryFn: () => obtenerSeguimientoDelReparto(fecha), refetchInterval: 15_000 });
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const alternar = (id: number): void =>
    setAbiertos((actual) => {
      const copia = new Set(actual);
      if (copia.has(id)) copia.delete(id);
      else copia.add(id);
      return copia;
    });

  if (seguimiento.isLoading) return <CargandoFilas filas={4} />;
  if (seguimiento.isError || !seguimiento.data) return <Alerta tipo="error">No se pudo cargar el recorrido del día. Revisá tu conexión e intentá de nuevo.</Alerta>;

  const { repartidores, sinSalir } = seguimiento.data;
  const enCalle = repartidores.filter((r) => r.estado !== 'termino').length;
  const entregados = repartidores.reduce((suma, r) => suma + r.entregados, 0);
  const enCamino = repartidores.reduce((suma, r) => suma + (r.total - r.entregados), 0);

  if (repartidores.length === 0 && sinSalir.length === 0) {
    return (
      <EstadoVacio icono="reparto" titulo="No hay pedidos para entregar">
        Cuando haya pedidos preparados, los vas a ver acá, y cuando un repartidor salga, vas a poder seguir su recorrido.
      </EstadoVacio>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[13.5px] text-tinta-3">
        {repartidores.length === 0 ? (
          <>
            <strong className="text-tinta">Todavía no salió ningún repartidor.</strong> Estos son los {sinSalir.length} {sinSalir.length === 1 ? 'pedido' : 'pedidos'} para entregar.
          </>
        ) : (
          <>
            <strong className="text-tinta">{enCalle}</strong> {enCalle === 1 ? 'repartidor en la calle' : 'repartidores en la calle'} · {entregados} {entregados === 1 ? 'entregado' : 'entregados'} · {enCamino} en camino
            {sinSalir.length > 0 && <> · {sinSalir.length} sin repartidor</>}
          </>
        )}
      </p>

      {repartidores.length > 0 && (
        <ul aria-label="Repartidores" className="m-0 flex list-none flex-col gap-3 p-0 lg:grid lg:grid-cols-2">
          {repartidores.map((r) => (
            <TarjetaDeRepartidor key={r.repartidor.id} r={r} abierto={abiertos.has(r.repartidor.id)} onAlternar={() => alternar(r.repartidor.id)} />
          ))}
        </ul>
      )}

      {sinSalir.length > 0 && (
        <section aria-label={repartidores.length === 0 ? 'Pedidos para entregar' : 'Sin repartidor'} className="flex flex-col rounded-tarjeta bg-suave-2 p-4 lg:border lg:border-linea lg:bg-transparent">
          <h2 className="m-0 mb-1 flex items-center gap-2 text-[15px] font-semibold">
            {repartidores.length === 0 ? 'Pedidos para entregar' : 'Sin repartidor'}
            <Insignia tono="neutro">{sinSalir.length}</Insignia>
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {sinSalir.map((p) => (
              <FilaDePedido key={p.pedidoId} p={p} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
