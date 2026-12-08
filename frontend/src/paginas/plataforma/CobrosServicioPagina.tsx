import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ETIQUETA_ESTADO_COBRO, listarCobrosServicio, type CobroServicio, type EstadoCobro } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Paginacion } from '../../componentes/Paginacion';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { AccionesDeCobro, DescripcionCobro, ImporteCobro, InsigniaCobro, ModalAnularCobro, ModalPagarCobro } from './comun';

const LIMITE = 20;

/** Todas las cuotas del servicio que se les cobra a las distribuidoras, con filtros por estado. */
export function CobrosServicioPagina() {
  const [estado, setEstado] = useState<EstadoCobro | ''>('');
  const [pagina, setPagina] = useState(1);
  const [pagando, setPagando] = useState<CobroServicio | null>(null);
  const [anulando, setAnulando] = useState<CobroServicio | null>(null);
  const filtros = { pagina, limite: LIMITE, estado };
  const cobros = useQuery({ queryKey: ['plataforma-cobros', filtros], queryFn: () => listarCobrosServicio(filtros), placeholderData: keepPreviousData });
  const total = cobros.data?.total ?? 0;

  return (
    <>
      <Encabezado titulo="Cobros del servicio" subtitulo={cobros.data ? `${total} ${total === 1 ? 'cuota' : 'cuotas'}${estado ? ' con este estado' : ''}. Las cuotas se emiten solas cada mes.` : 'Cuotas mensuales de las distribuidoras.'} />

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-[190px]">
          <Selector etiqueta="Estado de la cuota" etiquetaOculta value={estado} onChange={(e) => { setEstado(e.target.value as EstadoCobro | ''); setPagina(1); }}>
            <option value="">Todas las cuotas</option>
            {(Object.keys(ETIQUETA_ESTADO_COBRO) as EstadoCobro[]).map((s) => (
              <option key={s} value={s}>
                {ETIQUETA_ESTADO_COBRO[s]}
              </option>
            ))}
          </Selector>
        </div>
      </div>

      {cobros.isError && <Alerta tipo="error">No se pudieron cargar las cuotas.</Alerta>}

      <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
        {cobros.isLoading && <CargandoFilas />}
        {cobros.data?.datos.map((cobro) => (
          <li key={cobro.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-[220px] flex-1">
              <Link to={`/distribuidoras/${cobro.distribuidoraId}`} className="text-tinta no-underline hover:text-acento">
                <DescripcionCobro cobro={cobro} conDistribuidora />
              </Link>
            </div>
            <ImporteCobro cobro={cobro} />
            <InsigniaCobro estado={cobro.estado} />
            <AccionesDeCobro cobro={cobro} onPagar={() => setPagando(cobro)} onAnular={() => setAnulando(cobro)} />
          </li>
        ))}
      </ul>

      {cobros.data && cobros.data.datos.length === 0 && <EstadoVacio icono="cobranzas" titulo="No hay cuotas para mostrar">{estado ? 'Probá con otro estado.' : 'Las cuotas aparecen cuando una distribuidora tiene un precio mensual.'}</EstadoVacio>}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />

      {pagando && <ModalPagarCobro cobro={pagando} onCerrar={() => setPagando(null)} />}
      {anulando && <ModalAnularCobro cobro={anulando} onCerrar={() => setAnulando(null)} />}
    </>
  );
}
