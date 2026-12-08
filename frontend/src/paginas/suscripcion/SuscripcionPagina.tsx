import { useQuery } from '@tanstack/react-query';
import { obtenerSuscripcion } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { Dato, DescripcionCobro, ImporteCobro, InsigniaCobro, Tarjeta } from '../plataforma/comun';

/** Lo que la distribuidora le paga a SurtidoAPP por el servicio: plan, cuotas y estado. Solo lectura. */
export function SuscripcionPagina() {
  const consulta = useQuery({ queryKey: ['suscripcion'], queryFn: obtenerSuscripcion });
  const s = consulta.data;

  return (
    <>
      <Encabezado titulo="Mi suscripción" subtitulo="El servicio de SurtidoAPP: plan, cuotas y vencimientos." />
      {consulta.isError && <Alerta tipo="error">No se pudo cargar tu suscripción.</Alerta>}

      {s && Number(s.vencido.importe) > 0 && (
        <Alerta tipo="error">
          Tenés {s.vencido.cuotas} {s.vencido.cuotas === 1 ? 'cuota vencida' : 'cuotas vencidas'} por {formatearMoneda(s.vencido.importe)} ({s.vencido.diasDeAtraso} {s.vencido.diasDeAtraso === 1 ? 'día' : 'días'} de atraso). Para no perder el acceso al sistema, regularizá el pago con SurtidoAPP.
        </Alerta>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Tarjeta titulo="Tu plan">
          <dl className="m-0">
            <Dato etiqueta="Plan">{s?.plan?.nombre}</Dato>
            <Dato etiqueta="Cuota mensual">{s?.precioMensual ? formatearMoneda(s.precioMensual) : s ? 'Sin cargo' : null}</Dato>
            <Dato etiqueta="Vence el día">{s ? `${s.diaVencimiento} de cada mes` : null}</Dato>
            <Dato etiqueta="Cliente desde">{s ? formatearFecha(s.servicioDesde) : null}</Dato>
          </dl>
        </Tarjeta>
        <Tarjeta titulo="Estado de cuenta">
          <dl className="m-0">
            <Dato etiqueta="Pendiente de pago">{s ? formatearMoneda(s.pendiente) : null}</Dato>
            <Dato etiqueta="Vencido">{s ? formatearMoneda(s.vencido.importe) : null}</Dato>
            <Dato etiqueta="Próximo vencimiento">{s?.proximoVencimiento ? formatearFecha(s.proximoVencimiento) : s ? 'Ninguno' : null}</Dato>
          </dl>
        </Tarjeta>
      </div>

      <Tarjeta titulo="Cuotas">
        {s && s.cobros.length === 0 && <p className="m-0 text-[13px] text-apagado">Todavía no se emitió ninguna cuota.</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {s?.cobros.map((cobro) => (
            <li key={cobro.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-[180px] flex-1">
                <DescripcionCobro cobro={cobro} />
              </div>
              <ImporteCobro cobro={cobro} />
              <InsigniaCobro estado={cobro.estado} />
            </li>
          ))}
        </ul>
      </Tarjeta>
    </>
  );
}
