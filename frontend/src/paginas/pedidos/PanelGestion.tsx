import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ErrorApi } from '../../api/cliente';
import {
  confirmarPedido,
  editarPedido,
  entregarPedido,
  ETIQUETA_MOTIVO,
  prepararPedido,
  type MotivoAutorizable,
  type PedidoDetalle,
} from '../../api/pedidos';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Miniatura } from '../../componentes/PedidosUi';
import { ModalProblemaDeposito } from './ModalProblemaDeposito';
import { formatearMoneda } from '../../utilidades/formato';

const AUTORIZABLES: Record<MotivoAutorizable, string> = {
  limite_credito: 'Autorizo superar el límite de crédito',
  deuda_vencida: 'Autorizo el pedido aunque tenga deuda vencida',
};

interface Props {
  pedido: PedidoDetalle;
  /** Acción delicada que va al final del panel (por ejemplo, cancelar el pedido). */
  pie?: ReactNode;
}

/**
 * Panel de la distribuidora dentro del detalle de un pedido: resolver una revisión (ajustar cantidades,
 * actualizar precios o autorizar una excepción) y confirmar; luego preparar, entregar y cambiar la entrega.
 */
export function PanelGestion({ pedido: p, pie }: Props) {
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const puedeGestionar = tiene('pedidos:gestionar');
  const puedeAutorizar = tiene('pedidos:autorizar');
  const puedeConfirmar = tiene('pedidos:confirmar') || puedeGestionar || puedeAutorizar;
  const puedePreparar = tiene('pedidos:preparar');
  const [avisandoProblema, setAvisandoProblema] = useState(false);
  const puedeEntregar = tiene('pedidos:entregar');
  const porConfirmar = p.estado === 'pendiente' || p.estado === 'revisar';

  const [cantidades, setCantidades] = useState<Record<number, string>>(() => Object.fromEntries(p.lineas.map((l) => [l.id, String(l.cantidad)])));
  const [autorizar, setAutorizar] = useState<Set<MotivoAutorizable>>(new Set());
  const [actualizarPrecios, setActualizarPrecios] = useState(false);
  const [comentario, setComentario] = useState('');
  const [fecha, setFecha] = useState(p.fechaEntrega ?? '');
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso' | 'error'; texto: string } | null>(null);
  // Los productos ya se ven en «Productos» más abajo: acá se muestran solo los que tienen algo para revisar
  // (falta stock o cambió el precio); el resto queda plegado tras «Cambiar cantidades».
  const [verCantidades, setVerCantidades] = useState(false);
  const faltaStock = (l: (typeof p.lineas)[number]): boolean => l.stockDisponible !== undefined && l.stockDisponible < l.cantidad;
  const cambioDePrecio = (l: (typeof p.lineas)[number]): boolean => l.precioActual !== undefined && Number(l.precioActual) !== Number(l.precioUnitario);
  const conProblema = p.lineas.filter((l) => faltaStock(l) || cambioDePrecio(l));
  const lineasVisibles = verCantidades ? p.lineas : conProblema;
  const restantes = p.lineas.length - conProblema.length;

  const abiertas = p.incidencias.filter((i) => !i.resuelta);
  const motivos = new Set(abiertas.map((i) => i.motivo));
  const autorizables = (Object.keys(AUTORIZABLES) as MotivoAutorizable[]).filter((m) => motivos.has(m));
  const yaAutorizadas = (p.excepcionesAutorizadas ?? []).filter((m): m is MotivoAutorizable => m in AUTORIZABLES);
  // Lo que quien mira no puede resolver, y quién sí.
  const ajeno: string[] = [
    ...(!puedeGestionar && (motivos.has('sin_stock') || motivos.has('precio_desactualizado')) ? ['El stock y los precios los resuelve ventas o administración.'] : []),
    ...(!puedeAutorizar && autorizables.length > 0 ? ['Las excepciones de crédito las autoriza administración.'] : []),
  ];

  const refrescar = async (): Promise<void> => {
    await Promise.all(['pedido', 'pedidos', 'stock'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const alFallar = (e: unknown): void => {
    setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo completar la acción. Intentá de nuevo.' });
    void refrescar();
  };

  const cantidadInvalida = (id: number): boolean => !/^\d{1,4}$/.test(cantidades[id] ?? '');
  const ajustes = p.lineas.filter((l) => !cantidadInvalida(l.id) && Number(cantidades[l.id]) !== l.cantidad).map((l) => ({ lineaId: l.id, cantidad: Number(cantidades[l.id]) }));
  const hayInvalidas = puedeGestionar && p.lineas.some((l) => cantidadInvalida(l.id));

  const confirmar = useMutation({
    mutationFn: () => confirmarPedido(p.id, { ...(puedeGestionar ? { ajustes, actualizarPrecios } : {}), ...(puedeAutorizar ? { autorizar: [...autorizar] } : {}), comentario: comentario.trim() || null }),
    onSuccess: async ({ confirmado }) => {
      setAviso(confirmado ? { tipo: 'exito', texto: 'Pedido confirmado: el stock quedó reservado.' } : { tipo: 'aviso', texto: 'El pedido sigue en revisión: resolvé lo que falta y volvé a confirmar.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const preparar = useMutation({
    mutationFn: () => prepararPedido(p.id),
    onSuccess: async () => {
      setAviso({ tipo: 'exito', texto: 'Pedido marcado como preparado.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const entregar = useMutation({
    mutationFn: () => entregarPedido(p.id),
    onSuccess: async () => {
      setAviso({ tipo: 'exito', texto: 'Entrega registrada: se descontó el stock y se cargó la deuda en la cuenta corriente.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const cambiarFecha = useMutation({
    mutationFn: () => editarPedido(p.id, { fechaEntrega: fecha || null }),
    onSuccess: async () => {
      setAviso({ tipo: 'exito', texto: 'Fecha de entrega actualizada.' });
      await refrescar();
    },
    onError: alFallar,
  });

  const alternar = (m: MotivoAutorizable): void =>
    setAutorizar((previo) => {
      const siguiente = new Set(previo);
      if (siguiente.has(m)) siguiente.delete(m);
      else siguiente.add(m);
      return siguiente;
    });

  const credito = p.credito;
  return (
    <section aria-label="Gestión del pedido" className="flex flex-col gap-4 rounded-tarjeta border border-acento/30 bg-acento-fondo/40 p-5">
      <h2 className="m-0 text-[15px] font-semibold">Gestión del pedido</h2>
      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}

      {p.estado !== 'entregado' && p.estado !== 'cancelado' && puedeGestionar && (
        <div className="flex flex-wrap items-end gap-2.5 border-b border-linea pb-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="fecha-entrega" className="text-[12.5px] font-semibold text-tinta-2">Fecha de entrega</label>
            <input id="fecha-entrega" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-9 rounded-chico border border-borde bg-superficie px-2.5 text-[13px] focus:border-acento focus:outline-none" />
          </div>
          <Boton variante="secundario" className="h-9" cargando={cambiarFecha.isPending} disabled={!fecha || fecha === p.fechaEntrega} onClick={() => cambiarFecha.mutate()}>
            Guardar fecha
          </Boton>
        </div>
      )}

      {porConfirmar && !puedeConfirmar && <p className="m-0 text-[13px] text-apagado">Este pedido todavía no está confirmado.</p>}

      {porConfirmar && puedeConfirmar && (
        <>
          {abiertas.length > 0 && (
            <ul aria-label="Motivos de la revisión" className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
              {abiertas.map((i) => (
                <li key={i.id} className="flex gap-2 rounded-chico bg-superficie px-3 py-2">
                  <span className="font-semibold text-error">{ETIQUETA_MOTIVO[i.motivo] ?? i.motivo}</span>
                  <span className="text-tinta-3">{i.detalle}</span>
                </li>
              ))}
            </ul>
          )}

          {yaAutorizadas.length > 0 && (
            <p className="m-0 rounded-chico bg-exito-fondo px-3 py-2 text-[13px] font-medium text-exito">
              Excepción ya autorizada: {yaAutorizadas.map((m) => AUTORIZABLES[m].replace(/^Autorizo /, '').toLowerCase()).join(' · ')}.
            </p>
          )}
          {ajeno.length > 0 && <p className="m-0 text-[13px] text-apagado">{ajeno.join(' ')} Si no hay nada más que resolver, podés volver a validar y confirmar.</p>}

          {credito && (
            <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-1 text-[12.5px] sm:grid-cols-4">
              {[
                ['Saldo actual', formatearMoneda(credito.saldo)],
                ['Deuda vencida', formatearMoneda(credito.vencido)],
                ['Pedidos sin entregar', formatearMoneda(credito.comprometido)],
                ['Límite de crédito', credito.limite === null ? 'Sin tope' : formatearMoneda(credito.limite)],
              ].map(([t, v]) => (
                <div key={t} className="flex flex-col">
                  <dt className="text-apagado">{t}</dt>
                  <dd className="m-0 font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          {!verCantidades && restantes > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-chico bg-superficie px-3 py-2.5 text-[13px]">
              {!p.lineas.every((l) => l.stockDisponible !== undefined) ? (
                <span className="text-tinta-3">Los productos del pedido están más abajo.</span>
              ) : conProblema.length === 0 ? (
                <span className="font-medium text-exito">
                  Hay stock para {p.lineas.length === 1 ? 'el producto' : `los ${p.lineas.length} productos`} y los precios están al día.
                </span>
              ) : (
                <span className="font-medium text-exito">
                  {restantes === 1 ? 'El otro producto está bien' : `Los otros ${restantes} productos están bien`} (hay stock y el precio no cambió).
                </span>
              )}
              {puedeGestionar && (
                <button type="button" onClick={() => setVerCantidades(true)} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-acento">
                  Cambiar cantidades
                </button>
              )}
            </div>
          )}

          {lineasVisibles.length > 0 && (
          <div className="flex flex-col">
            <h3 className="m-0 mb-1 text-[13px] font-semibold">
              {verCantidades ? (puedeGestionar ? 'Cantidades (0 quita el producto)' : 'Productos del pedido') : `Para revisar${puedeGestionar ? ' (podés cambiar la cantidad; 0 lo quita)' : ''}`}
            </h3>
            <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
              {lineasVisibles.map((l) => {
                const faltante = faltaStock(l);
                const cambioPrecio = cambioDePrecio(l);
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <Miniatura url={l.producto.imagenUrl} nombre={l.producto.nombre} tamano={36} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[13px] font-semibold">{l.producto.nombre}</span>
                      <span className="text-[11.5px] text-apagado">
                        Pidió {l.cantidad} · <span className={faltante ? 'font-semibold text-error' : ''}>stock disponible {l.stockDisponible ?? '—'}</span>
                        {cambioPrecio && <span className="font-semibold text-aviso"> · precio actual {formatearMoneda(l.precioActual!, { centavos: true })} (pedido a {formatearMoneda(l.precioUnitario, { centavos: true })})</span>}
                      </span>
                    </div>
                    {!puedeGestionar && <span className="text-[13.5px] font-semibold">{l.cantidad}</span>}
                    {puedeGestionar && <input
                      inputMode="numeric"
                      aria-label={`Cantidad a entregar de ${l.producto.nombre}`}
                      aria-invalid={cantidadInvalida(l.id) || undefined}
                      value={cantidades[l.id] ?? ''}
                      onChange={(e) => setCantidades((c) => ({ ...c, [l.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                      className="h-9 w-16 rounded-chico border border-borde bg-superficie text-center text-[13.5px] font-semibold focus:border-acento focus:outline-none aria-[invalid=true]:border-error"
                    />}
                  </li>
                );
              })}
            </ul>
          </div>
          )}

          <div className="flex flex-col gap-2 text-[13px]">
            {puedeGestionar && motivos.has('precio_desactualizado') && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={actualizarPrecios} onChange={(e) => setActualizarPrecios(e.target.checked)} className="size-4 accent-[#1F5BEA]" />
                Actualizar los precios a los vigentes
              </label>
            )}
            {puedeAutorizar && autorizables.map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input type="checkbox" checked={autorizar.has(m)} onChange={() => alternar(m)} className="size-4 accent-[#1F5BEA]" />
                {AUTORIZABLES[m]}
              </label>
            ))}
            <input aria-label="Comentario para el historial" placeholder="Comentario para el historial (opcional)" value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={300} className="h-9 w-full rounded-chico border border-borde bg-superficie px-3 text-[13px] focus:border-acento focus:outline-none" />
          </div>

          <div className="flex">
            <Boton className="h-12 w-full lg:ml-auto lg:h-10 lg:w-auto" cargando={confirmar.isPending} disabled={hayInvalidas} onClick={() => confirmar.mutate()}>
              {p.estado === 'revisar' ? 'Volver a validar y confirmar' : 'Confirmar pedido'}
            </Boton>
          </div>
        </>
      )}

      {p.estado === 'confirmado' && puedePreparar && (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-tinta-3">El stock está reservado. Cuando la mercadería esté lista, marcalo como preparado. Si al armarlo falta algo, avisá el problema.</p>
          <div className="flex flex-col gap-2 lg:flex-row lg:justify-end">
            <Boton variante="secundario" className="w-full lg:w-auto" onClick={() => setAvisandoProblema(true)}>Avisar un problema de stock</Boton>
            <Boton className="w-full lg:w-auto" cargando={preparar.isPending} onClick={() => preparar.mutate()}>Marcar como preparado</Boton>
          </div>
        </div>
      )}
      {p.estado === 'preparado' && puedeEntregar && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <p className="m-0 text-[13px] text-tinta-3">Al registrar la entrega se descuenta el stock y se carga la deuda en la cuenta del comercio.</p>
          <Boton className="h-12 w-full lg:h-10 lg:w-auto" cargando={entregar.isPending} onClick={() => entregar.mutate()}>Registrar entrega</Boton>
        </div>
      )}
      {(p.estado === 'confirmado' && !puedePreparar) || (p.estado === 'preparado' && !puedeEntregar) ? <p className="m-0 text-[13px] text-apagado">Tu rol no puede avanzar este pedido.</p> : null}

      {pie && <div className="flex justify-center border-t border-linea pt-3 lg:justify-end">{pie}</div>}
      {avisandoProblema && (
        <ModalProblemaDeposito
          pedido={p}
          onCerrar={() => setAvisandoProblema(false)}
          onHecho={(advertencias) => {
            setAvisandoProblema(false);
            const base = 'Problema avisado: el stock se ajustó y el pedido volvió a revisión para que lo resuelvan ventas o administración.';
            setAviso(advertencias.length > 0 ? { tipo: 'aviso', texto: `${base} ${advertencias.join(' ')}` } : { tipo: 'exito', texto: base });
            void refrescar();
          }}
        />
      )}
    </section>
  );
}
