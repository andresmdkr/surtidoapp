import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { crearPedido, obtenerMiComercio } from '../../api/pedidos';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { Miniatura, SelectorCantidad } from '../../componentes/PedidosUi';
import { useCarrito } from '../../carrito/ContextoCarrito';
import { BotonRepetirPedido } from '../../carrito/RepetirPedido';
import { Encabezado } from '../../layout/Encabezado';
import { describirFechaDeEntrega } from '../../utilidades/dias';
import { describirPresentacion, formatearMoneda } from '../../utilidades/formato';
import { calcularLinea, pesosACentavos } from '../../utilidades/iva';
import { useQuitarAnimado } from '../../carrito/useQuitarAnimado';

interface CambioDePrecio {
  productoId: number;
  nombre: string;
  precioAnterior: string;
  precioActual: string;
}
interface ProductoNoDisponible {
  productoId: number;
  nombre: string | null;
  motivo: 'inactivo' | 'inexistente';
}

/** Revisión final del pedido: cantidades, totales, fecha de entrega estimada y envío. */
export function NuevoPedido() {
  const carrito = useCarrito();
  const animado = useQuitarAnimado(carrito.quitar);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const ubicacion = useLocation();
  const [observaciones, setObservaciones] = useState('');
  const [aviso, setAviso] = useState<string | null>((ubicacion.state as { aviso?: string } | null)?.aviso ?? null);
  const [problemas, setProblemas] = useState<{ tipo: 'error' | 'aviso'; titulo: string; lineas: string[] } | null>(null);
  const miComercio = useQuery({ queryKey: ['mi-comercio'], queryFn: obtenerMiComercio });

  const enviar = useMutation({
    mutationFn: () =>
      crearPedido({
        lineas: carrito.items.map((i) => ({ productoId: i.productoId, cantidad: i.cantidad, precioEsperado: i.precio })),
        observaciones: observaciones.trim() || null,
        claveIdempotencia: carrito.clave,
      }),
    onSuccess: async (pedido) => {
      carrito.vaciar();
      await Promise.all(['pedidos', 'mi-comercio'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      navegar(`/pedidos/${pedido.id}`, { replace: true, state: { aviso: `¡Listo! Enviamos tu pedido #${pedido.numero}. Te avisamos cuando lo confirmen.` } });
    },
    onError: (error) => {
      if (error instanceof ErrorApi && error.codigo === 'PRECIOS_ACTUALIZADOS') {
        const cambios = error.detalles as unknown as CambioDePrecio[];
        carrito.actualizarPrecios(new Map(cambios.map((c) => [c.productoId, c.precioActual])));
        setProblemas({
          tipo: 'aviso',
          titulo: 'Cambiaron algunos precios. Ya los actualizamos: revisá el total y volvé a enviar.',
          lineas: cambios.map((c) => `${c.nombre}: de ${formatearMoneda(c.precioAnterior)} a ${formatearMoneda(c.precioActual)}`),
        });
      } else if (error instanceof ErrorApi && error.codigo === 'PRODUCTOS_NO_DISPONIBLES') {
        const faltan = error.detalles as unknown as ProductoNoDisponible[];
        for (const f of faltan) carrito.quitar(f.productoId);
        setProblemas({
          tipo: 'aviso',
          titulo: 'Sacamos de tu pedido productos que ya no están en el catálogo. Revisalo y volvé a enviar.',
          lineas: faltan.map((f) => f.nombre ?? `Producto #${f.productoId}`),
        });
      } else {
        setProblemas({ tipo: 'error', titulo: error instanceof ErrorApi ? error.message : 'No se pudo enviar el pedido. Revisá tu conexión: no se perdió nada, podés volver a intentarlo.', lineas: [] });
      }
    },
  });

  if (carrito.items.length === 0 && !enviar.isSuccess) {
    return (
      <>
        <Encabezado titulo="Tu pedido" subtitulo="Todavía no agregaste productos." />
        {aviso && <Alerta tipo="info">{aviso}</Alerta>}
        <EstadoVacio icono="pedidos" titulo="Tu pedido está vacío" accion={<div className="mt-1 flex flex-wrap justify-center gap-2.5"><Link to="/catalogo" className="inline-flex h-11 items-center rounded-chico bg-oscuro px-4 text-[13px] font-semibold text-white no-underline hover:bg-oscuro-hover hover:text-white">Ir al catálogo</Link><BotonRepetirPedido /></div>}>
          Elegí productos del catálogo o repetí tu último pedido.
        </EstadoVacio>
      </>
    );
  }

  const { totales } = carrito;
  const cuenta = miComercio.data?.cuenta;
  const soloContado = cuenta?.limiteCredito !== undefined && cuenta.limiteCredito !== null && Number(cuenta.limiteCredito) === 0;
  const superaCredito = cuenta?.creditoDisponible != null && !soloContado && pesosACentavos(cuenta.creditoDisponible) < totales.total;
  const sinStock = carrito.items.filter((i) => i.disponibilidad === 'sin_stock');
  const pocas = carrito.items.filter((i) => i.disponibilidad === 'ultimas');

  return (
    <>
      <Encabezado titulo="Revisá tu pedido" subtitulo="Chequeá las cantidades. Podés cambiar o quitar productos antes de enviarlo." />

      {aviso && <Alerta tipo="info">{aviso}</Alerta>}
      {problemas && (
        <Alerta tipo={problemas.tipo}>
          <p className="m-0 font-semibold">{problemas.titulo}</p>
          {problemas.lineas.length > 0 && (
            <ul className="m-0 mt-1 list-disc pl-5">
              {problemas.lineas.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
        </Alerta>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Productos del pedido" className="flex min-w-0 flex-col">
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {carrito.items.map((i) => {
              const sub = calcularLinea(pesosACentavos(i.precio), i.cantidad, i.alicuotaIva).subtotal;
              return (
                <li key={i.productoId} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 ${animado.clase(i.productoId)}`}>
                  <Miniatura url={i.imagenUrl} nombre={i.nombre} tamano={48} />
                  <div className="flex min-w-[160px] flex-1 flex-col gap-0.5">
                    <span className="text-[13.5px] font-semibold">{i.nombre}</span>
                    <span className="text-[12px] text-apagado">
                      {describirPresentacion(i.unidadVenta, i.unidadesPorBulto)} · {formatearMoneda(i.precio)} c/u
                    </span>
                    {i.disponibilidad === 'sin_stock' && <span className="w-fit"><Insignia tono="error">Sin stock por ahora</Insignia></span>}
                    {i.disponibilidad === 'ultimas' && <span className="w-fit"><Insignia tono="aviso">Últimas unidades</Insignia></span>}
                  </div>
                  <SelectorCantidad nombre={i.nombre} cantidad={i.cantidad} onCambiar={(n) => carrito.cambiarCantidad(i.productoId, n)} onQuitar={() => animado.quitarAnimado(i.productoId)} />
                  <span className="w-24 text-right text-[14px] font-semibold">{formatearMoneda(sub / 100)}</span>
                  <button type="button" onClick={() => animado.quitarAnimado(i.productoId)} aria-label={`Quitar ${i.nombre}`} className="text-[12.5px] font-medium text-apagado underline hover:text-error">
                    Quitar
                  </button>
                </li>
              );
            })}
          </ul>
          <Link to="/catalogo" className="mt-3 text-[13px] font-semibold">
            + Seguir agregando productos
          </Link>
        </section>

        <aside aria-label="Resumen del pedido" className="flex h-fit flex-col gap-3.5 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <dl className="m-0 flex flex-col gap-2 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-apagado">Subtotal sin IVA</dt>
              <dd className="m-0">{formatearMoneda(totales.neto / 100, { centavos: true })}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-apagado">IVA</dt>
              <dd className="m-0">{formatearMoneda(totales.iva / 100, { centavos: true })}</dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-linea pt-2.5">
              <dt className="font-semibold">Total</dt>
              <dd className="m-0 text-[22px] font-semibold tracking-[-0.02em]">{formatearMoneda(totales.total / 100, { centavos: true })}</dd>
            </div>
          </dl>

          <div className="rounded-chico bg-suave-2 px-3 py-2.5 text-[12.5px] text-tinta-2">
            <strong>Entrega estimada:</strong>{' '}
            {miComercio.data ? (miComercio.data.zona?.proximaEntrega ? describirFechaDeEntrega(miComercio.data.zona.proximaEntrega) : 'a coordinar con la distribuidora') : 'calculando…'}
            <br />
            <span className="text-apagado">La fecha final la confirma la distribuidora.</span>
          </div>

          {soloContado && <Alerta tipo="info">Tu cuenta es de solo contado: este pedido se paga al recibirlo.</Alerta>}
          {superaCredito && <Alerta tipo="aviso">Este pedido supera tu crédito disponible ({formatearMoneda(cuenta?.creditoDisponible ?? 0)}). Podés enviarlo igual: la distribuidora lo va a revisar con vos.</Alerta>}
          {sinStock.length > 0 && <Alerta tipo="aviso">{sinStock.length === 1 ? 'Un producto no tiene' : `${sinStock.length} productos no tienen`} stock por ahora. Podés enviar el pedido igual: lo confirmamos cuando llegue la mercadería.</Alerta>}
          {sinStock.length === 0 && pocas.length > 0 && <Alerta tipo="info">Algunos productos están en últimas unidades: puede que no alcance para todo.</Alerta>}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="observaciones" className="text-[12.5px] font-semibold text-tinta-2">
              Observaciones (opcional)
            </label>
            <textarea id="observaciones" rows={2} maxLength={500} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Por ejemplo: entregar por la mañana" className="w-full resize-y rounded-chico border border-borde bg-superficie px-3 py-2 text-[13px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15" />
          </div>

          <Boton anchoCompleto cargando={enviar.isPending} onClick={() => { setAviso(null); setProblemas(null); enviar.mutate(); }}>
            Enviar pedido
          </Boton>
          <p className="m-0 text-center text-[11.5px] text-apagado">Tocalo una sola vez: si se corta la conexión, podés volver a intentar sin que se duplique.</p>
        </aside>
      </div>
    </>
  );
}
