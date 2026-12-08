import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { listarPedidos } from '../../api/pedidos';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { ChipFecha } from '../../componentes/PedidosUi';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { hoyArgentina } from '../../utilidades/dias';
import { formatearMoneda } from '../../utilidades/formato';
import { RecorridoDelDia } from './RecorridoDelDia';

export { hoyArgentina };

type Pestana = 'repartir' | 'entregados';
const PESTANAS: { id: Pestana; texto: string }[] = [
  { id: 'repartir', texto: 'Para repartir' },
  { id: 'entregados', texto: 'Entregados' },
];

/**
 * Pantalla de pedidos del repartidor, pensada para que sea simple: ve lo que tiene para llevar (con el mapa), deja afuera
 * lo que no va a llevar hoy y arranca todo el recorrido con un solo botón; o va directo a un único pedido.
 */
export function HojaDeReparto() {
  const navegar = useNavigate();
  const [pestana, setPestana] = useState<Pestana>('repartir');
  const entregados = useQuery({ queryKey: ['pedidos', { reparto: 'entregados' }], queryFn: () => listarPedidos({ estado: 'entregado', limite: 20 }), enabled: pestana === 'entregados' });
  const paraRepartir = useQuery({ queryKey: ['pedidos', { reparto: 'preparados' }], queryFn: () => listarPedidos({ estado: 'preparado', limite: 100 }) });
  const cantidad = paraRepartir.data?.total;

  return (
    <>
      <Encabezado titulo="Entregas" subtitulo={cantidad === undefined ? 'Los pedidos listos para llevar.' : cantidad === 0 ? 'No tenés pedidos para repartir por ahora.' : `${cantidad} ${cantidad === 1 ? 'pedido listo' : 'pedidos listos'} para repartir`} />

      <Pestanas etiqueta="Entregas" pestanas={PESTANAS} activa={pestana} onCambiar={setPestana} />

      {pestana === 'repartir' && <RecorridoDelDia />}

      {pestana === 'entregados' && (
        <>
          {entregados.isLoading && <CargandoFilas filas={3} />}
          {entregados.data && entregados.data.datos.length === 0 && <EstadoVacio icono="pedidos" titulo="Todavía no hay entregas">Los pedidos que marques como entregados aparecen acá.</EstadoVacio>}
          <ul className="m-0 -mx-4 flex list-none flex-col divide-y divide-linea-2 p-0 lg:mx-0">
            {entregados.data?.datos.map((p) => (
              <li key={p.id} className="flex cursor-pointer items-center gap-3 px-4 py-3 active:bg-suave-2 lg:px-0" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) navegar(`/pedidos/${p.id}`); }}>
                <ChipFecha fecha={p.fechaEntrega} />
                <Link to={`/pedidos/${p.id}`} className="min-w-0 flex-1 text-[17px] font-bold text-tinta no-underline hover:text-acento lg:text-[14px] lg:font-semibold">
                  {p.comercio.nombre}
                  <span className="block text-[13px] font-normal text-apagado lg:text-[12px]">Pedido #{p.numero}</span>
                </Link>
                <span className="text-[17px] font-bold lg:text-[14px] lg:font-semibold">{formatearMoneda(p.total)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
