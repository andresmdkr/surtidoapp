import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { AYUDA_ESTADO, SITUACION_COMISION, cancelarPedido, ETIQUETA_ESTADO, ETIQUETA_MOTIVO, MOTIVOS_CANCELACION, obtenerPedido, type CodigoCancelacion } from '../../api/pedidos';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Selector } from '../../componentes/Selector';
import { Boton } from '../../componentes/Boton';
import { Icono } from '../../componentes/Icono';
import { ChipFecha, EstadoPedidoTexto, Miniatura } from '../../componentes/PedidosUi';
import { Modal } from '../../componentes/Modal';
import { SeguimientoDelPedido } from '../../componentes/SeguimientoDelPedido';
import { BotonRepetirPedido } from '../../carrito/RepetirPedido';
import { EnlaceMapa, EnlaceTelefono } from '../../componentes/Contacto';
import { VolverA } from '../../componentes/VolverA';
import { ultimaListaDe } from '../../utilidades/useFiltrosEnUrl';
import { Encabezado } from '../../layout/Encabezado';
import { BloqueFactura } from './BloqueFactura';
import { PanelGestion } from './PanelGestion';
import { describirFechaDeEntrega } from '../../utilidades/dias';
import { describirPresentacion, formatearFecha, formatearFechaHora, formatearMoneda } from '../../utilidades/formato';

/**
 * Un dato de la ficha de entrega. En el celular es una fila: la etiqueta a la izquierda y el valor a la derecha.
 * En computadora la etiqueta va arriba y el valor abajo, así entran los cuatro datos en una sola fila y se leen de un vistazo.
 */
function FilaDato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-linea-2 py-2 text-[13.5px] last:border-b-0 lg:flex-col lg:justify-start lg:gap-1 lg:border-b-0 lg:py-0">
      <dt className="shrink-0 text-apagado lg:text-[12.5px]">{etiqueta}</dt>
      <dd className="m-0 text-right font-medium break-words lg:text-left">{children || <span className="font-normal text-apagado">—</span>}</dd>
    </div>
  );
}

export function PedidoDetalle() {
  const { id: idTexto } = useParams();
  const id = Number(idTexto);
  const { perfil, tiene } = useAuth();
  const cliente = useQueryClient();
  const ubicacion = useLocation();
  const pedido = useQuery({ queryKey: ['pedido', id], queryFn: () => obtenerPedido(id), enabled: Number.isInteger(id) });
  const [aviso] = useState<string | null>((ubicacion.state as { aviso?: string } | null)?.aviso ?? null);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [codigo, setCodigo] = useState<CodigoCancelacion>('sin_stock');
  const [error, setError] = useState<string | null>(null);

  const cancelar = useMutation({
    mutationFn: () => cancelarPedido(id, perfil?.rol === 'comercio' ? { motivo: motivo.trim() || null } : { motivo: motivo.trim() || null, codigo }),
    onSuccess: async () => {
      setCancelando(false);
      setError(null);
      await Promise.all(['pedido', 'pedidos'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
    },
    onError: (e) => {
      setCancelando(false);
      setError(e instanceof ErrorApi ? e.message : 'No se pudo cancelar el pedido. Intentá de nuevo.');
      void cliente.invalidateQueries({ queryKey: ['pedido', id] });
    },
  });

  if (pedido.isLoading) return <p role="status" className="text-[13px] text-apagado">Cargando pedido…</p>;
  if (pedido.isError || !pedido.data) {
    const noExiste = pedido.error instanceof ErrorApi && pedido.error.estado === 404;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
        <h1 className="m-0 font-serif text-[26px] font-medium">{noExiste ? 'No encontramos ese pedido' : 'No se pudo cargar el pedido'}</h1>
        <Link to="/pedidos" className="text-[13px] font-semibold">
          {perfil?.rol === 'comercio' ? 'Volver a mis pedidos' : 'Volver a pedidos'}
        </Link>
      </div>
    );
  }

  const p = pedido.data;
  const esComercio = perfil?.rol === 'comercio';
  const esPreventista = perfil?.rol === 'preventista';
  const abiertas = p.incidencias.filter((i) => !i.resuelta);
  const conPanel = !esComercio && !esPreventista && ['pendiente', 'revisar', 'confirmado', 'preparado'].includes(p.estado);
  // Cancelar va al final de la gestión (o suelto, para el comercio): una acción delicada, sin competir con las demás.
  const botonCancelar = p.puedeCancelar ? (
    <Boton variante="fantasma" className="text-error! hover:bg-error-fondo!" onClick={() => setCancelando(true)}>
      <Icono nombre="cerrar" tamano={16} grosor={2.4} />
      Cancelar pedido
    </Boton>
  ) : null;

  return (
    <>
      <VolverA a={`/pedidos${ultimaListaDe(esComercio ? 'mis-pedidos' : 'pedidos')}`} texto={esComercio ? 'Mis pedidos' : 'Pedidos'} />
      <Encabezado
        titulo={`Pedido #${p.numero}`}
        subtitulo={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <EstadoPedidoTexto estado={p.estado} />
            <span>Hecho el {formatearFecha(p.creadoEn)}</span>
            {!esComercio && p.creadoPor && <span>Cargado por {p.creadoPor}</span>}
          </span>
        }
      />

      {!esComercio && (
        <section aria-label="Datos de entrega" className="flex flex-col gap-1 rounded-tarjeta bg-suave-2 p-5 lg:border lg:border-linea lg:bg-transparent">
          <h2 className="m-0 mb-1 text-[15px] font-semibold">Entrega</h2>
          <dl className="m-0 lg:grid lg:grid-cols-4 lg:gap-x-8 lg:gap-y-4">
            <FilaDato etiqueta="Comercio">
              {tiene('comercios:ver') ? (
                <Link to={`/comercios/${p.comercio.id}`} className="font-semibold text-enlace no-underline hover:text-enlace-hover hover:underline">
                  {p.comercio.nombre}
                </Link>
              ) : (
                p.comercio.nombre
              )}
              {p.comercio.zona && <span className="block text-[12px] font-normal text-apagado">{p.comercio.zona}</span>}
            </FilaDato>
            <FilaDato etiqueta="Entrega">{p.fechaEntrega ? describirFechaDeEntrega(p.fechaEntrega) : null}</FilaDato>
            <FilaDato etiqueta="Dirección">{p.comercio.direccion && <EnlaceMapa discreto direccion={p.comercio.direccion} />}</FilaDato>
            <FilaDato etiqueta="Teléfono">{p.comercio.telefono && <EnlaceTelefono discreto telefono={p.comercio.telefono} className="justify-end lg:justify-start" />}</FilaDato>
            {p.preventista !== undefined && (
              <FilaDato etiqueta="Preventista">
                {p.preventista && (
                  <>
                    {p.preventista.id === perfil?.id ? 'Vos' : p.preventista.nombre}
                    {p.preventista.comision === null && <span className="block text-[12px] font-normal text-apagado">Sin porcentaje de comisión cargado</span>}
                    {p.preventista.comision && (
                      <span className="block text-[12px] font-normal text-tinta-3">
                        {p.preventista.id === perfil?.id ? 'Tu comisión' : 'Comisión'}{' '}
                        <strong className={p.preventista.comision.situacion === 'ganada' ? 'text-exito' : p.preventista.comision.situacion === 'sin_comision' ? 'text-apagado line-through' : 'text-tinta'}>
                          {formatearMoneda(p.preventista.comision.monto)}
                        </strong>{' '}
                        ({String(p.preventista.comision.porcentaje).replace('.', ',')} %) · {SITUACION_COMISION[p.preventista.comision.situacion]}
                      </span>
                    )}
                  </>
                )}
              </FilaDato>
            )}
          </dl>
          {p.observaciones && <p className="m-0 mt-1 rounded-chico bg-superficie px-3 py-2 text-[13px] text-tinta-2"><strong>Observaciones del comercio:</strong> {p.observaciones}</p>}
        </section>
      )}
      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}
      {esComercio && <p className="m-0 text-[13.5px] text-tinta-3">{AYUDA_ESTADO[p.estado]}</p>}
      {p.estado === 'preparado' && !esPreventista && <SeguimientoDelPedido pedidoId={p.id} esComercio={esComercio} />}
      {abiertas.length > 0 && esComercio && (
        <Alerta tipo="aviso">
          <p className="m-0 font-semibold">Estamos revisando tu pedido por:</p>
          <ul className="m-0 mt-1 list-disc pl-5">
            {abiertas.map((i, k) => (
              <li key={k}>{i.detalle ?? ETIQUETA_MOTIVO[i.motivo] ?? i.motivo}</li>
            ))}
          </ul>
        </Alerta>
      )}

      {p.estado === 'cancelado' && (
        <Alerta tipo="aviso">
          <strong>Pedido cancelado.</strong> {p.historial.filter((h) => h.estado === 'cancelado').at(-1)?.comentario ?? ''}
        </Alerta>
      )}

      {conPanel && <PanelGestion pedido={p} pie={botonCancelar} />}

      {!conPanel && botonCancelar && <div className="flex border-t border-linea pt-4">{botonCancelar}</div>}

      <div className="flex flex-wrap gap-2.5">
        {esComercio && p.estado !== 'cancelado' && <BotonRepetirPedido pedidoId={p.id} etiqueta="Repetir este pedido" />}
      </div>

      {!esComercio && !esPreventista && p.estado === 'entregado' && <BloqueFactura pedidoId={p.id} numero={p.numero} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Productos del pedido" className="flex min-w-0 flex-col rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 className="m-0 mb-1 text-[15px] font-semibold">Productos</h2>
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {p.lineas.map((l) => (
              <li key={l.id} className="flex items-center gap-3.5 py-3">
                <Miniatura url={l.producto.imagenUrl} nombre={l.producto.nombre} tamano={44} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[13.5px] font-semibold">{l.producto.nombre}</span>
                  <span className="text-[12px] text-apagado">
                    {l.cantidad} × {describirPresentacion(l.producto.unidadVenta, l.producto.unidadesPorBulto)} · {formatearMoneda(l.precioUnitario)} c/u
                  </span>
                </div>
                <span className="text-[14px] font-semibold">{formatearMoneda(l.subtotal)}</span>
              </li>
            ))}
          </ul>
          <dl className="m-0 mt-2 flex flex-col gap-1.5 border-t border-linea pt-3 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-apagado">Subtotal sin IVA</dt>
              <dd className="m-0">{formatearMoneda(p.subtotalNeto, { centavos: true })}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-apagado">IVA</dt>
              <dd className="m-0">{formatearMoneda(p.totalIva, { centavos: true })}</dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="font-semibold">Total</dt>
              <dd className="m-0 text-[20px] font-semibold tracking-[-0.02em]">{formatearMoneda(p.total, { centavos: true })}</dd>
            </div>
          </dl>
        </section>

        <div className="flex flex-col gap-5">
          {esComercio && (
            <section aria-label="Entrega" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
              <h2 className="m-0 text-[15px] font-semibold">Entrega</h2>
              <div className="flex items-center gap-3">
                <ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} />
                <span className="text-[13px]">{p.estado === 'cancelado' ? 'Pedido cancelado' : p.fechaEntrega ? <>{describirFechaDeEntrega(p.fechaEntrega)}{p.estado !== 'entregado' && <span className="block text-[12px] text-apagado">Fecha estimada</span>}</> : 'A coordinar con la distribuidora'}</span>
              </div>
              {p.observaciones && <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[12.5px] text-tinta-2"><strong>{esComercio ? 'Tus observaciones:' : 'Observaciones del comercio:'}</strong> {p.observaciones}</p>}
            </section>
          )}

          <section aria-label="Historial" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
            <h2 className="m-0 text-[15px] font-semibold">Historial</h2>
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {p.historial.map((h, k) => (
                <li key={k} className="relative flex gap-3 pl-0.5 text-[13px]">
                  <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${k === p.historial.length - 1 ? 'bg-acento ring-4 ring-acento/15' : 'bg-borde-2'}`} />
                  <div className="flex flex-col">
                    <span className="font-semibold">{ETIQUETA_ESTADO[h.estado]}</span>
                    <span className="text-[12px] text-apagado">
                      {formatearFechaHora(h.fecha)}
                      {h.usuarioNombre ? ` · ${h.usuarioNombre}` : ''}
                    </span>
                    {h.comentario && h.comentario !== 'Pedido enviado' && <span className="text-[12px] text-tinta-3">{h.comentario}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {cancelando && (
        <Modal titulo="¿Cancelar el pedido?" etiqueta={`Pedido #${p.numero}`} onCerrar={() => setCancelando(false)} ancho={460}>
          {esComercio ? (
            <>
              <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">Se cancela el pedido #{p.numero}. Si lo necesitás de nuevo, podés repetirlo desde Mis pedidos.</p>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="motivo-cancelacion" className="text-[12.5px] font-semibold text-tinta-2">
                  Motivo (opcional)
                </label>
                <input id="motivo-cancelacion" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Por ejemplo: me equivoqué de producto" className="h-11 w-full rounded-chico border border-borde bg-superficie px-3 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]" />
              </div>
            </>
          ) : (
            <>
              <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
                Se cancela el pedido #{p.numero} de <strong>{p.comercio.nombre}</strong>. El comercio recibe una notificación (y un email) con el motivo.
              </p>
              <Selector etiqueta="Motivo" value={codigo} onChange={(e) => setCodigo(e.target.value as CodigoCancelacion)}>
                {MOTIVOS_CANCELACION.map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {m.etiqueta}
                  </option>
                ))}
              </Selector>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="motivo-cancelacion" className="text-[12.5px] font-semibold text-tinta-2">
                  Mensaje para el comercio (opcional)
                </label>
                <input id="motivo-cancelacion" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Si lo dejás vacío, se envía el texto del motivo" className="h-11 w-full rounded-chico border border-borde bg-superficie px-3 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]" />
                <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[12.5px] text-tinta-3">
                  <strong className="text-tinta-2">El comercio va a leer:</strong> «{motivo.trim() || MOTIVOS_CANCELACION.find((m) => m.codigo === codigo)!.texto}»
                </p>
              </div>
            </>
          )}
          <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
            <Boton variante="secundario" onClick={() => setCancelando(false)}>
              No, volver
            </Boton>
            <Boton className="bg-error hover:bg-[#c93a3f]" cargando={cancelar.isPending} onClick={() => cancelar.mutate()}>
              Sí, cancelar pedido
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
