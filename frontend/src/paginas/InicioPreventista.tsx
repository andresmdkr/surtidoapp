import { useQuery } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { obtenerMiResumen, type ComercioParaVisitar } from '../api/preventistas';
import { Alerta } from '../componentes/Alerta';
import { Variacion } from '../componentes/Variacion';
import { describirFechaDeEntrega } from '../utilidades/dias';
import { formatearMoneda } from '../utilidades/formato';
import { urlMapa } from '../utilidades/contacto';

/** Una cifra del mes: en la computadora, una tarjeta chica; en el celular, un renglón (para que la ruta quede a la vista). */
function Cifra({ titulo, valor, detalle }: { titulo: string; valor: string; detalle: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-4 py-2.5 sm:flex sm:flex-col sm:gap-1 sm:rounded-tarjeta sm:border sm:border-linea sm:bg-superficie sm:px-5 sm:py-4">
      <span className="text-[13px] text-tinta-2 sm:text-[12.5px] sm:text-apagado">{titulo}</span>
      <span className="text-[17px] font-bold tracking-tight sm:text-[22px]">{valor}</span>
      <span className="col-span-2 text-[11.5px] text-tinta-3 sm:text-[12px]">{detalle}</span>
    </div>
  );
}

/** Lo que conviene saber de un comercio antes de ir: si ya pidió, si hace mucho que no pide y si debe. */
function Etiquetas({ c, limite }: { c: ComercioParaVisitar; limite: number }) {
  const vencido = Number(c.deudaVencida);
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px]">
      {c.pedidoEnCurso ? (
        <span className="font-semibold text-exito">Ya tiene un pedido en curso</span>
      ) : c.diasSinPedir === null ? (
        <span className="font-semibold text-aviso">Nunca pidió</span>
      ) : c.diasSinPedir >= limite ? (
        <span className="font-semibold text-aviso">Hace {c.diasSinPedir} días que no pide</span>
      ) : (
        <span className="text-apagado">Último pedido hace {c.diasSinPedir} {c.diasSinPedir === 1 ? 'día' : 'días'}</span>
      )}
      {vencido > 0 && <span className="font-semibold text-error">Deuda vencida {formatearMoneda(vencido)}</span>}
    </span>
  );
}

/** Botones de una fila de la ruta: el principal (oscuro) y los secundarios (con borde). */
const BOTON = 'inline-flex h-9 items-center justify-center rounded-chico px-3 text-[12.5px] font-semibold no-underline sm:h-8';
const BOTON_SECUNDARIO = `${BOTON} border border-borde-2 text-tinta hover:bg-suave-2`;
const BOTON_PRINCIPAL = `${BOTON} bg-oscuro text-white hover:bg-oscuro-hover hover:text-white`;

/**
 * Inicio del preventista: cómo le va en el mes (ventas de su cartera y comisión estimada) y la ruta de visitas.
 * La ruta separa lo que hay que hacer (los comercios sin pedido, agrupados por su próximo reparto: conviene tomarles el
 * pedido antes de ese día) de lo que ya está hecho (los que tienen un pedido en curso), que queda plegado.
 */
export function InicioPreventista() {
  const resumen = useQuery({ queryKey: ['preventista', 'resumen'], queryFn: obtenerMiResumen });
  // null = sin elegir: se muestran los que ya pidieron solo si no queda nadie para visitar.
  const [yaPidieronAbierto, setYaPidieronAbierto] = useState<boolean | null>(null);
  if (resumen.isError) return <Alerta tipo="error">No se pudo cargar tu cartera. Revisá tu conexión e intentá de nuevo.</Alerta>;
  const r = resumen.data;
  if (!r) return <p className="m-0 text-[13px] text-apagado">Buscando tu cartera…</p>;

  const ventas = Number(r.ventasMes);
  const anterior = Number(r.ventasMesAnterior);
  const variacion = anterior > 0 ? Math.round(((ventas - anterior) / anterior) * 100) : null;
  const delComercio = r.pedidosEntregados - r.cargadosPorMi;
  const aVisitar = r.visitas.filter((c) => c.pedidoEnCursoId === null);
  const yaPidieron = r.visitas.filter((c) => c.pedidoEnCursoId !== null);
  const verYaPidieron = yaPidieronAbierto ?? aVisitar.length === 0;
  // Agrupa los que hay que visitar por su próximo día de reparto y su zona (ya vienen ordenados así).
  const grupos: { fecha: string | null; comercios: ComercioParaVisitar[] }[] = [];
  for (const c of aVisitar) {
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.fecha === c.proximaEntrega && ultimo.comercios[0]?.zona === c.zona) ultimo.comercios.push(c);
    else grupos.push({ fecha: c.proximaEntrega, comercios: [c] });
  }

  return (
    <>
      <section aria-label="Tu mes" className="flex flex-col divide-y divide-linea-2 rounded-tarjeta border border-linea bg-superficie sm:grid sm:grid-cols-3 sm:gap-3 sm:divide-y-0 sm:border-0 sm:bg-transparent">
        <Cifra
          titulo="Ventas de tu cartera este mes"
          valor={formatearMoneda(ventas)}
          detalle={variacion === null ? 'Pedidos entregados a tus comercios.' : <Variacion pct={variacion} contexto="contra el mismo tramo del mes pasado" />}
        />
        <Cifra titulo="Pedidos entregados" valor={String(r.pedidosEntregados)} detalle={`${r.cargadosPorMi} los cargaste vos y ${delComercio} los hizo el comercio`} />
        <Cifra
          titulo="Tu comisión estimada"
          valor={r.comisionEstimada === null ? '—' : formatearMoneda(r.comisionEstimada)}
          detalle={r.comisionPorcentaje === null ? 'La distribuidora todavía no cargó tu porcentaje.' : `${String(r.comisionPorcentaje).replace('.', ',')} % de lo entregado a tu cartera`}
        />
      </section>

      <section aria-label="Ruta de visitas" className="flex flex-col gap-1 rounded-tarjeta border border-linea bg-superficie p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 text-[15px] font-semibold">Para visitar{r.visitas.length > 0 ? ` (${aVisitar.length})` : ''}</h2>
          <Link to="/pedidos" className="text-[12.5px] font-semibold">Pedidos de tu cartera →</Link>
        </div>
        <p className="m-0 text-[12.5px] text-tinta-3">
          {r.visitas.length === 0
            ? 'Todavía no tenés comercios asignados. El administrador te los asigna desde la ficha de cada comercio.'
            : aVisitar.length === 0
              ? '¡Todos tus comercios ya tienen un pedido en curso!'
              : 'Comercios sin pedido, ordenados por el próximo día de reparto: visitalos antes para que su pedido salga ese día.'}
        </p>
        {grupos.map((g) => (
          <Fragment key={`${g.fecha ?? 'sin'}-${g.comercios[0]?.zona ?? ''}`}>
            <h3 className="m-0 mt-3 border-b border-linea pb-1.5 text-[12px] font-semibold tracking-[0.05em] text-apagado uppercase">
              {g.fecha ? `Reparto del ${describirFechaDeEntrega(g.fecha).toLowerCase()}` : 'Sin día de reparto'} · {g.comercios[0]?.zona ?? 'sin zona'}
            </h3>
            <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
              {g.comercios.map((c) => (
                <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3 sm:py-2.5">
                  <Link to={`/comercios/${c.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5 text-inherit no-underline">
                    <span className="text-[13.5px] font-semibold sm:truncate">{c.nombre}</span>
                    <Etiquetas c={c} limite={r.diasSinPedir} />
                  </Link>
                  <span className="flex shrink-0 flex-wrap gap-1.5">
                    {c.direccion && (
                      <a href={urlMapa(c.direccion)} target="_blank" rel="noopener noreferrer" className={BOTON_SECUNDARIO}>
                        Cómo llegar
                      </a>
                    )}
                    <Link to={`/pedidos/tomar/${c.id}`} className={BOTON_PRINCIPAL}>
                      Tomar pedido
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </section>

      {yaPidieron.length > 0 && (
        <section aria-label="Ya pidieron" className="flex flex-col gap-1 rounded-tarjeta border border-linea bg-superficie p-5">
          <button type="button" aria-expanded={verYaPidieron} onClick={() => setYaPidieronAbierto(!verYaPidieron)} className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left">
            <span className="text-[15px] font-semibold">Ya pidieron ({yaPidieron.length})</span>
            <span className="text-[12.5px] font-semibold text-acento">{verYaPidieron ? 'Ocultar' : 'Ver'}</span>
          </button>
          {verYaPidieron && (
            <ul className="m-0 mt-2 flex list-none flex-col divide-y divide-linea-2 p-0">
              {yaPidieron.map((c) => (
                <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3 sm:py-2.5">
                  <Link to={`/comercios/${c.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5 text-inherit no-underline">
                    <span className="text-[13.5px] font-semibold sm:truncate">{c.nombre}</span>
                    <Etiquetas c={c} limite={r.diasSinPedir} />
                  </Link>
                  <span className="flex shrink-0 flex-wrap gap-1.5">
                    <Link to={`/pedidos/${c.pedidoEnCursoId}`} className={BOTON_SECUNDARIO}>
                      Ver pedido
                    </Link>
                    <Link to={`/pedidos/tomar/${c.id}`} className={BOTON_SECUNDARIO}>
                      Tomar otro
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
