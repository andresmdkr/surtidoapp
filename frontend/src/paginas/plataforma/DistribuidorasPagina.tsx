import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ETIQUETA_ESTADO_SERVICIO, listarDistribuidoras, type EstadoServicio } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { ContrasenaTemporal } from '../../componentes/ContrasenaTemporal';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { Avatar, FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { colorCumplimiento, InsigniaServicio } from './comun';
import { DistribuidoraFormulario } from './DistribuidoraFormulario';

const COLUMNAS = 'grid-cols-[minmax(0,1.4fr)_110px_minmax(0,1fr)_130px_150px_90px]';

/** Distribuidoras clientes de SurtidoAPP: estado del servicio, plan y cumplimiento de pagos. */
export function DistribuidorasPagina() {
  const esMovil = useEsMovil();
  const navegar = useNavigate();
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState<EstadoServicio | ''>('');
  const [creando, setCreando] = useState(false);
  const [acceso, setAcceso] = useState<{ id: number; nombre: string; admin: { nombre: string; email: string; passwordTemporal: string } } | null>(null);
  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros = { buscar: buscarDiferido, estado };
  const lista = useQuery({ queryKey: ['plataforma-distribuidoras', filtros], queryFn: () => listarDistribuidoras(filtros), placeholderData: keepPreviousData });
  const total = lista.data?.length ?? 0;

  return (
    <>
      <Encabezado titulo="Distribuidoras" subtitulo={lista.data ? `${total} ${total === 1 ? 'distribuidora cliente' : 'distribuidoras clientes'}${buscarDiferido || estado ? ' con estos filtros' : ''}.` : 'Clientes que usan SurtidoAPP.'} />

      <BuscadorYFiltros
        etiqueta="Buscar distribuidora"
        placeholder="Buscar por nombre o CUIT"
        valor={buscar}
        onCambio={setBuscar}
        filtrosActivos={estado ? 1 : 0}
        onLimpiar={() => setEstado('')}
        filtros={
          <div className="w-[170px]">
            <Selector etiqueta="Estado del servicio" etiquetaOculta={!esMovil} value={estado} onChange={(e) => setEstado(e.target.value as EstadoServicio | '')}>
              <option value="">Todos los estados</option>
              {(Object.keys(ETIQUETA_ESTADO_SERVICIO) as EstadoServicio[]).map((s) => (
                <option key={s} value={s}>
                  {ETIQUETA_ESTADO_SERVICIO[s]}
                </option>
              ))}
            </Selector>
          </div>
        }
        accion={<BotonFlotante texto="Nueva distribuidora" onClick={() => setCreando(true)} />}
      />

      {lista.isError && <Alerta tipo="error">No se pudo cargar la lista de distribuidoras.</Alerta>}

      {esMovil ? (
        <>
          {lista.isLoading && <CargandoFilas />}
          {lista.data && lista.data.length > 0 && (
            <ListaMovil etiqueta="Distribuidoras">
              {lista.data.map((d) => (
                <FilaMovil
                  key={d.id}
                  a={`/distribuidoras/${d.id}`}
                  inicio={<Avatar nombre={d.nombre} tono="acento" />}
                  titulo={d.nombre}
                  subtitulo={`${d.plan?.nombre ?? 'Sin plan'} · ${d.precioMensual ? `${formatearMoneda(d.precioMensual)} por mes` : 'no se cobra'}`}
                  etiquetas={
                    <>
                      <InsigniaServicio estado={d.estado} />
                      {Number(d.cumplimiento.importeVencido) > 0 && <Insignia tono="error">Debe {formatearMoneda(d.cumplimiento.importeVencido)}</Insignia>}
                    </>
                  }
                  final={d.cumplimiento.porcentaje === null ? undefined : `${d.cumplimiento.porcentaje} %`}
                  finalDetalle={d.cumplimiento.porcentaje === null ? 'Sin cuotas aún' : 'Cumplimiento'}
                />
              ))}
            </ListaMovil>
          )}
        </>
      ) : (
      <div className="overflow-x-auto">
        <div role="table" aria-label="Distribuidoras" className="min-w-[860px]">
          <div role="row" className={`grid ${COLUMNAS} items-center gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase`}>
            <span role="columnheader">Distribuidora</span>
            <span role="columnheader">Servicio</span>
            <span role="columnheader">Plan</span>
            <span role="columnheader">Cumplimiento</span>
            <span role="columnheader">Último ingreso</span>
            <span role="columnheader" className="text-right">Comercios</span>
          </div>
          {lista.isLoading && <CargandoFilas />}
          {lista.data?.map((d) => {
            const tono = colorCumplimiento(d.cumplimiento.porcentaje);
            return (
              <div role="row" key={d.id} className={`grid min-h-[58px] ${COLUMNAS} items-center gap-3.5 border-b border-linea-2 py-2`}>
                <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                  <Link to={`/distribuidoras/${d.id}`} className="truncate text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">
                    {d.nombre}
                  </Link>
                  <span className="truncate text-[11.5px] text-apagado">{d.adminEmail ?? 'Sin administrador'}</span>
                </div>
                <div role="cell">
                  <InsigniaServicio estado={d.estado} />
                </div>
                <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13px] text-tinta-2">{d.plan?.nombre ?? 'Sin plan'}</span>
                  <span className="text-[11.5px] text-apagado">{d.precioMensual ? `${formatearMoneda(d.precioMensual)} por mes` : 'No se cobra'}</span>
                </div>
                <div role="cell" className="flex flex-col gap-0.5">
                  <span className={`text-[13px] font-semibold ${tono === 'exito' ? 'text-exito' : tono === 'aviso' ? 'text-aviso' : tono === 'error' ? 'text-error' : 'text-apagado'}`}>
                    {d.cumplimiento.porcentaje === null ? 'Sin cuotas aún' : `${d.cumplimiento.porcentaje} %`}
                  </span>
                  {Number(d.cumplimiento.importeVencido) > 0 && <span className="text-[11.5px] text-error">Debe {formatearMoneda(d.cumplimiento.importeVencido)}</span>}
                </div>
                <span role="cell" className="text-[12.5px] text-tinta-3">{d.ultimoAcceso ? formatearFecha(d.ultimoAcceso) : 'Nunca ingresó'}</span>
                <span role="cell" className="text-right text-[13px]">{d.comercios}</span>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {lista.data && lista.data.length === 0 && (
        <EstadoVacio icono="comercios" titulo={buscarDiferido || estado ? 'No hay distribuidoras con esos filtros' : 'Todavía no hay distribuidoras'}>
          {buscarDiferido || estado ? 'Probá con otra búsqueda o sacá algún filtro.' : 'Creá la primera con el botón «Nueva distribuidora».'}
        </EstadoVacio>
      )}

      {creando && (
        <DistribuidoraFormulario
          onCerrar={() => setCreando(false)}
          onCreada={(id, nombre, admin) => {
            setCreando(false);
            setAcceso({ id, nombre, admin });
          }}
        />
      )}
      {acceso && (
        <ContrasenaTemporal
          nombre={acceso.admin.nombre}
          email={acceso.admin.email}
          password={acceso.admin.passwordTemporal}
          onCerrar={() => {
            const id = acceso.id;
            setAcceso(null);
            navegar(`/distribuidoras/${id}`);
          }}
        />
      )}
    </>
  );
}
