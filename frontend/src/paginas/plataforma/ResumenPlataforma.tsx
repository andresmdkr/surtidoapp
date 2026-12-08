import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { resumenPlataforma } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { formatearMoneda } from '../../utilidades/formato';
import { Indicador, periodoLegible } from './comun';

/** Inicio del dueño de SurtidoAPP: distribuidoras clientes, lo que se cobra por el servicio y quién está en mora. */
export function ResumenPlataforma() {
  const resumen = useQuery({ queryKey: ['plataforma-resumen'], queryFn: resumenPlataforma, refetchInterval: 120_000 });
  if (resumen.isError) return <Alerta tipo="error">No se pudo cargar el resumen. Revisá tu conexión e intentá de nuevo.</Alerta>;
  const r = resumen.data;

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
        <Indicador etiqueta="Distribuidoras activas" valor={String(r?.distribuidoras.activas ?? '—')} detalle={r ? `${r.distribuidoras.suspendidas} suspendidas · ${r.distribuidoras.baja} de baja` : undefined} />
        <Indicador etiqueta="Ingreso mensual" valor={formatearMoneda(r?.ingresoMensualRecurrente ?? 0)} detalle="Suma de las cuotas de las activas" />
        <Indicador etiqueta={r ? `Cobrado en ${periodoLegible(r.mes.periodo)}` : 'Cobrado este mes'} valor={formatearMoneda(r?.mes.cobrado ?? 0)} tono="exito" detalle={r ? `De ${formatearMoneda(r.mes.emitido)} emitidos` : undefined} />
        <Indicador etiqueta="Vencido sin cobrar" valor={formatearMoneda(r?.vencido.importe ?? 0)} tono={Number(r?.vencido.importe ?? 0) > 0 ? 'error' : undefined} detalle={r ? `${r.vencido.distribuidoras} ${r.vencido.distribuidoras === 1 ? 'distribuidora' : 'distribuidoras'} en mora` : undefined} />
      </div>

      <section aria-label="Distribuidoras en mora" className="flex flex-col gap-2 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 text-[15px] font-semibold">Distribuidoras en mora</h2>
          <Link to="/cobros-servicio" className="text-[12.5px] font-semibold">
            Ver todas las cuotas →
          </Link>
        </div>
        {r && r.enMora.length === 0 && <p className="m-0 text-[13px] text-apagado">Todas las distribuidoras están al día con el servicio.</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {r?.enMora.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2.5">
              <Link to={`/distribuidoras/${m.id}`} className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">
                {m.nombre}
              </Link>
              <span className="text-[12px] text-error">
                {m.diasDeAtraso} {m.diasDeAtraso === 1 ? 'día' : 'días'} de atraso
              </span>
              <span className="text-[13.5px] font-semibold">{formatearMoneda(m.importe)}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="m-0 text-[12.5px] text-apagado">
        Desde acá administrás el servicio, no los datos de cada distribuidora: no ves sus pedidos, comercios ni precios.{' '}
        <Link to="/distribuidoras" className="font-semibold">
          Ir a Distribuidoras →
        </Link>
      </p>
    </>
  );
}
