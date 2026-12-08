import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { abrirPdfFactura, estadoFacturacion, ETIQUETA_AMBIENTE, facturarPedido, listarFacturas, listarPendientes, type Factura, type PedidoPendiente } from '../../api/facturas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { ETIQUETA_CONDICION_IVA, type CondicionIva } from '../../api/comercios';
import { Paginacion } from '../../componentes/Paginacion';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { ModalAnularFactura } from './ModalAnularFactura';
import { ModalConfiguracionFacturacion } from './ModalConfiguracionFacturacion';
import { TarjetaDelegacionArca } from './TarjetaDelegacionArca';

const LIMITE = 12;

const PESTANAS = [
  { id: 'pendientes', texto: 'Por facturar' },
  { id: 'emitidas', texto: 'Emitidas' },
  { id: 'anuladas', texto: 'Anuladas' },
] as const;

/** Botón que descarga y abre el PDF de una factura emitida. */
export function BotonPdf({ factura, comprobante = 'la factura', texto = 'Ver PDF' }: { factura: Pick<Factura, 'id' | 'numeroCompleto'>; comprobante?: string; texto?: string }) {
  const [error, setError] = useState(false);
  const [cargando, setCargando] = useState(false);
  return (
    <>
      <Boton
        variante="secundario"
        className="h-8 px-3 whitespace-nowrap"
        cargando={cargando}
        aria-label={`Ver el PDF de ${comprobante} ${factura.numeroCompleto}`}
        onClick={() => {
          setCargando(true);
          setError(false);
          abrirPdfFactura(factura.id)
            .catch(() => setError(true))
            .finally(() => setCargando(false));
        }}
      >
        {texto}
      </Boton>
      {error && <span role="alert" className="text-[11.5px] text-error">No se pudo abrir</span>}
    </>
  );
}

/** Facturación electrónica: pedidos entregados por facturar, facturas emitidas y estado de la conexión con ARCA. */
export function FacturacionPagina() {
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const puedeEmitir = tiene('facturas:emitir');
  const [pestana, setPestana] = useState<'pendientes' | 'emitidas' | 'anuladas'>('pendientes');
  const [pagina, setPagina] = useState(1);
  const [buscar, setBuscar] = useState('');
  const [configurando, setConfigurando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string; pdf?: { factura: Pick<Factura, 'id' | 'numeroCompleto'>; comprobante?: string } } | null>(null);
  const [anulando, setAnulando] = useState<Factura | null>(null);

  const estado = useQuery({ queryKey: ['facturacion', 'estado'], queryFn: estadoFacturacion, staleTime: 30_000 });
  const filtros = { pagina, limite: LIMITE, buscar: buscar.trim() || undefined };
  const pendientes = useQuery({ queryKey: ['facturacion', 'pendientes', filtros], queryFn: () => listarPendientes(filtros), enabled: pestana === 'pendientes', placeholderData: keepPreviousData });
  const emitidas = useQuery({ queryKey: ['facturas', pestana, filtros], queryFn: () => listarFacturas({ ...filtros, estado: pestana === 'anuladas' ? 'anulada' : 'emitida' }), enabled: pestana !== 'pendientes', placeholderData: keepPreviousData });

  const refrescar = (): Promise<unknown> => Promise.all(['facturacion', 'facturas', 'pedidos'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
  const facturar = useMutation({
    mutationFn: (p: PedidoPendiente) => facturarPedido(p.pedidoId),
    onSuccess: async (f) => {
      setAviso({ tipo: 'exito', texto: `Factura ${f.tipo} ${f.numeroCompleto} emitida.`, pdf: { factura: f } });
      await refrescar();
    },
    onError: (e) => {
      setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo emitir la factura. Intentá de nuevo.' });
      void refrescar();
    },
  });

  const config = estado.data;
  const arca = config?.arca;
  const lista = pestana === 'pendientes' ? pendientes : emitidas;
  const total = lista.data?.total ?? 0;
  const arcaOk = arca?.servidores ? Object.values(arca.servidores).every((v) => v === 'OK') : arca?.modo === 'simulado';

  return (
    <>
      <Encabezado titulo="Facturación" subtitulo="Facturas electrónicas de los pedidos entregados." />

      <section aria-label="Conexión con ARCA" className="flex flex-wrap items-center justify-between gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-4">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className={`mt-1.5 size-2.5 shrink-0 self-start rounded-full ${arca?.error ? 'bg-error' : arcaOk ? 'bg-exito' : 'bg-aviso'}`} />
          <div className="flex flex-col gap-0.5">
            <span className="text-[13.5px] font-semibold">
              {arca ? (arca.modo === 'simulado' ? 'ARCA simulado' : arca.error ? 'Sin conexión con ARCA' : `ARCA conectado (${arca.ambiente === 'produccion' ? 'producción' : 'homologación'})`) : 'Consultando ARCA…'}
            </span>
            <span className="text-[12px] text-apagado">
              {arca?.modo === 'simulado' && 'Las facturas se emiten en modo de prueba, sin conectarse a ARCA: no tienen validez fiscal.'}
              {arca?.error && arca.error}
              {arca?.servidores && !arca.error && `Aplicación ${arca.servidores.app} · Base ${arca.servidores.db} · Autenticación ${arca.servidores.auth}`}
            </span>
          </div>
        </div>
        {tiene('facturas:emitir') && (
          <Boton variante="secundario" onClick={() => setConfigurando(true)}>
            Datos del emisor
          </Boton>
        )}
      </section>

      {config && config.delegacion.modo === 'real' && <TarjetaDelegacionArca delegacion={config.delegacion} puedeVerificar={puedeEmitir} />}

      {config && config.faltantes.length > 0 && (
        <Alerta tipo="aviso">
          Para poder facturar falta completar: {config.faltantes.join(', ')}. {puedeEmitir ? 'Cargalos en "Datos del emisor".' : 'Pedile al administrador que los cargue.'}
        </Alerta>
      )}
      {aviso && (
        <Alerta tipo={aviso.tipo} accion={aviso.pdf ? <BotonPdf factura={aviso.pdf.factura} {...(aviso.pdf.comprobante ? { comprobante: aviso.pdf.comprobante } : {})} /> : undefined}>
          {aviso.texto}
        </Alerta>
      )}

      {pestana === 'pendientes' && (
        <p className="m-0 text-[12.5px] leading-relaxed text-apagado">
          <strong className="font-semibold text-tinta-2">El tipo de factura no se elige: se define solo</strong><span className="max-lg:hidden"> según la condición frente al IVA de tu distribuidora y la de cada comercio. Un responsable inscripto emite <strong>A</strong> a otro responsable inscripto o monotributista y <strong>B</strong> a consumidores finales y exentos; un monotributista siempre emite <strong>C</strong>. Si un comercio tiene mal la condición, corregila en su ficha antes de facturar.</span><span className="lg:hidden"> según tu condición frente al IVA y la del comercio (A, B o C).</span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pestanas etiqueta="Facturas" pestanas={PESTANAS} activa={pestana} onCambiar={(id) => { setPestana(id); setPagina(1); }} />
        <input type="search" aria-label="Buscar" placeholder="Comercio o número…" value={buscar} onChange={(e) => { setBuscar(e.target.value); setPagina(1); }} className="h-9 w-56 rounded-chico border border-borde bg-superficie px-3 text-[13px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15" />
      </div>

      {lista.isError && <Alerta tipo="error">No se pudieron cargar los datos. Revisá tu conexión e intentá de nuevo.</Alerta>}
      {lista.isLoading && <CargandoFilas filas={5} />}

      {pestana === 'pendientes' && (
        <ul aria-label="Pedidos por facturar" className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {pendientes.data?.datos.map((p) => (
            <li key={p.pedidoId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <Link to={`/pedidos/${p.pedidoId}`} className="text-[16px] leading-snug font-semibold text-tinta no-underline hover:text-acento lg:text-[13.5px]">
                  Pedido #{p.numero} · {p.comercio.nombre}
                </Link>
                <span className="flex flex-wrap items-center gap-2 text-[13px] text-apagado lg:text-[12px]">
                  Entregado {p.entregadoEn ? formatearFecha(p.entregadoEn) : ''}
                  {p.tipoPrevisto ? <Insignia tono="acento">Factura {p.tipoPrevisto}</Insignia> : <Insignia tono="aviso">Tipo sin definir</Insignia>}
                  <span>{p.comercio.condicionIva ? ETIQUETA_CONDICION_IVA[p.comercio.condicionIva as CondicionIva] ?? p.comercio.condicionIva : 'Sin condición frente al IVA'}</span>
                </span>
                {p.errorDetalle && <span className="max-w-[560px] text-[12px] text-error">Último intento fallido: {p.errorDetalle}</span>}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[14px] font-semibold">{formatearMoneda(p.total)}</span>
                {puedeEmitir && (
                  <Boton variante="secundario" className="h-8 px-3" aria-label={`Emitir factura del pedido #${p.numero}`} disabled={facturar.isPending || (config?.faltantes.length ?? 0) > 0} onClick={() => facturar.mutate(p)}>
                    {p.errorDetalle ? 'Reintentar' : 'Emitir factura'}
                  </Boton>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pestana !== 'pendientes' && (
        <ul aria-label={pestana === 'emitidas' ? 'Facturas emitidas' : 'Facturas anuladas'} className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {emitidas.data?.datos.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[16px] font-semibold lg:text-[13.5px]">Factura {f.tipo} {f.numeroCompleto}</span>
                <span className="text-[13.5px] text-apagado lg:text-[12px]">
                  {f.comercio.nombre} · pedido #{f.pedidoNumero} · {f.fechaEmision ? formatearFecha(f.fechaEmision) : ''}
                </span>
                {f.estado === 'anulada' && (
                  <span className="text-[12.5px] text-error lg:text-[12px]">
                    Anulada{f.anuladaEn ? ` el ${formatearFecha(f.anuladaEn)}` : ''}
                    {f.notaCredito ? ` · nota de crédito ${f.tipo} ${f.notaCredito.numeroCompleto}` : ''}
                    {f.motivoAnulacion ? ` · ${f.motivoAnulacion}` : ''}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {f.estado === 'anulada' && <Insignia tono="error">Anulada</Insignia>}
                {f.ambiente !== 'produccion' && <Insignia tono="aviso">{ETIQUETA_AMBIENTE[f.ambiente]}</Insignia>}
                <span className={`text-[14px] font-semibold ${f.estado === 'anulada' ? 'text-apagado line-through' : ''}`}>{formatearMoneda(f.importeTotal)}</span>
                <BotonPdf factura={f} />
                {f.estado === 'anulada' && f.notaCredito && <BotonPdf factura={f.notaCredito} comprobante="la nota de crédito" texto="Nota de crédito" />}
                {f.estado === 'emitida' && puedeEmitir && (
                  <Boton variante="fantasma" className="h-8 px-3 text-error hover:bg-error-fondo" aria-label={`Anular la factura ${f.numeroCompleto}`} onClick={() => setAnulando(f)}>
                    Anular
                  </Boton>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {lista.data && lista.data.datos.length === 0 && (
        <EstadoVacio icono="facturacion" titulo={pestana === 'pendientes' ? 'No hay pedidos por facturar' : pestana === 'emitidas' ? 'Todavía no hay facturas emitidas' : 'No hay facturas anuladas'}>
          {pestana === 'pendientes' ? 'Los pedidos entregados aparecen acá hasta que se les emite la factura.' : pestana === 'emitidas' ? 'Cuando emitas una factura la vas a ver acá.' : 'Las facturas que anules (con su nota de crédito) aparecen acá.'}
        </EstadoVacio>
      )}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />

      {anulando && (
        <ModalAnularFactura
          factura={anulando}
          onCerrar={() => setAnulando(null)}
          onAnulada={async (anulada) => {
            setAnulando(null);
            setAviso({
              tipo: 'exito',
              texto: `Factura ${anulada.tipo} ${anulada.numeroCompleto} anulada con la nota de crédito ${anulada.notaCredito?.numeroCompleto ?? ''}. El pedido #${anulada.pedidoNumero} volvió a «Por facturar».`,
              ...(anulada.notaCredito ? { pdf: { factura: anulada.notaCredito, comprobante: 'la nota de crédito' } } : {}),
            });
            await refrescar();
          }}
        />
      )}

      {configurando && config && (
        <ModalConfiguracionFacturacion
          configuracion={config.configuracion}
          onCerrar={() => setConfigurando(false)}
          onGuardado={async () => {
            setConfigurando(false);
            setAviso({ tipo: 'exito', texto: 'Datos del emisor guardados.' });
            await refrescar();
          }}
        />
      )}
    </>
  );
}
