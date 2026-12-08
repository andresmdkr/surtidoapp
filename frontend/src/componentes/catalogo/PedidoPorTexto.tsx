import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { interpretarPedidoEscrito, obtenerCapacidades, type DudaDeTexto, type PedidoDeTexto, type ProductoCatalogo } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { useCarrito } from '../../carrito/ContextoCarrito';
import { formatearMoneda } from '../../utilidades/formato';
import { useDictado } from '../../utilidades/useDictado';
import { Alerta } from '../Alerta';
import { Boton } from '../Boton';
import { Icono } from '../Icono';
import { Modal } from '../Modal';
import { Miniatura, SelectorCantidad } from '../PedidosUi';
import { paraElCarrito } from './TarjetaDeProducto';

const EJEMPLO = 'Ej.: 2 cajas de galletitas, una yerba playadito y 3 alfajores';

/** Lo que se entendió, para revisar: se ajustan las cantidades, se elige entre las dudas y recién ahí se agrega al pedido. */
function Revision({ resultado, onAgregar, onVolver }: { resultado: PedidoDeTexto; onAgregar: (items: { producto: ProductoCatalogo; cantidad: number }[]) => void; onVolver: () => void }) {
  const [cantidades, setCantidades] = useState<Record<number, number>>(() => Object.fromEntries(resultado.lineas.map((l) => [l.producto.id, l.cantidad])));
  const [quitados, setQuitados] = useState<ReadonlySet<number>>(new Set());
  // Cada duda se resuelve eligiendo una opción (o descartándola).
  const [elegidas, setElegidas] = useState<Record<number, number>>({});
  const [descartadas, setDescartadas] = useState<ReadonlySet<number>>(new Set());

  const porId = new Map<number, ProductoCatalogo>();
  for (const l of resultado.lineas) porId.set(l.producto.id, l.producto);
  resultado.dudas.forEach((d) => d.opciones.forEach((o) => porId.set(o.id, o)));

  const items: { producto: ProductoCatalogo; cantidad: number }[] = [];
  for (const l of resultado.lineas) if (!quitados.has(l.producto.id)) items.push({ producto: l.producto, cantidad: cantidades[l.producto.id] ?? l.cantidad });
  resultado.dudas.forEach((d, i) => {
    const id = elegidas[i];
    if (id === undefined) return;
    const producto = porId.get(id)!;
    const existente = items.find((x) => x.producto.id === id);
    if (existente) existente.cantidad += d.cantidad;
    else items.push({ producto, cantidad: d.cantidad });
  });
  const pendientes = resultado.dudas.filter((_, i) => elegidas[i] === undefined && !descartadas.has(i)).length;
  const total = items.reduce((s, x) => s + Number(x.producto.precio) * x.cantidad, 0);

  const duda = (d: DudaDeTexto, i: number) => (
    <li key={i} className="flex flex-col gap-2 rounded-chico bg-aviso-fondo/60 p-3">
      <span className="text-[13px] font-semibold">
        «{d.texto}»: ¿cuál de estos? <span className="font-normal text-apagado">(x{d.cantidad})</span>
      </span>
      <div role="group" aria-label={`Opciones para «${d.texto}»`} className="flex flex-wrap gap-2">
        {d.opciones.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={elegidas[i] === o.id}
            onClick={() => setElegidas((e) => ({ ...e, [i]: o.id }))}
            className={`min-h-9 cursor-pointer rounded-full border px-3 py-1 text-left text-[12.5px] font-medium transition-colors ${elegidas[i] === o.id ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
          >
            {o.nombre}
          </button>
        ))}
        <button type="button" onClick={() => setDescartadas((s) => new Set(s).add(i))} className="min-h-9 cursor-pointer border-0 bg-transparent px-2 text-[12.5px] font-semibold text-apagado underline">
          Ninguno
        </button>
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[13px] text-apagado">Revisá lo que entendí. Todavía no se agregó nada a tu pedido.</p>

      {resultado.lineas.length > 0 && (
        <ul aria-label="Productos entendidos" className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {resultado.lineas.map((l) =>
            quitados.has(l.producto.id) ? null : (
              <li key={l.producto.id} className="flex items-center gap-3 py-2.5">
                <Miniatura url={l.producto.imagenUrl} nombre={l.producto.nombre} tamano={44} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="line-clamp-2 text-[13.5px] leading-snug font-semibold [overflow-wrap:anywhere]">{l.producto.nombre}</span>
                  <span className="truncate text-[12px] text-apagado">Escribiste: «{l.texto}»</span>
                </div>
                <SelectorCantidad
                  variante="suave"
                  nombre={l.producto.nombre}
                  cantidad={cantidades[l.producto.id] ?? l.cantidad}
                  onCambiar={(n) => setCantidades((c) => ({ ...c, [l.producto.id]: n }))}
                  onQuitar={() => setQuitados((q) => new Set(q).add(l.producto.id))}
                />
              </li>
            ),
          )}
        </ul>
      )}

      {resultado.dudas.length > 0 && <ul aria-label="Para elegir" className="m-0 flex list-none flex-col gap-2 p-0">{resultado.dudas.map((d, i) => (descartadas.has(i) ? null : duda(d, i)))}</ul>}

      {resultado.noEncontrado.length > 0 && (
        <Alerta tipo="aviso">
          No encontré en el catálogo: {resultado.noEncontrado.map((t) => `«${t}»`).join(', ')}. Podés buscarlo a mano.
        </Alerta>
      )}
      {resultado.lineas.length === 0 && resultado.dudas.length === 0 && <Alerta tipo="aviso">No pude armar ningún producto con lo que escribiste. Probá con otras palabras o buscá en el catálogo.</Alerta>}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linea pt-4">
        <button type="button" onClick={onVolver} className="min-h-10 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-acento hover:underline">
          ← Escribir de nuevo
        </button>
        <Boton disabled={items.length === 0 || pendientes > 0} onClick={() => onAgregar(items)}>
          {pendientes > 0 ? `Elegí ${pendientes === 1 ? 'una opción' : `${pendientes} opciones`}` : `Agregar al pedido (${items.length}) · ${formatearMoneda(total)}`}
        </Boton>
      </div>
    </div>
  );
}

type ItemsPropuestos = { producto: ProductoCatalogo; cantidad: number }[];

function CuadroDePedido({ onCerrar, onAgregar }: { onCerrar: () => void; onAgregar?: (items: ItemsPropuestos) => void }) {
  const carrito = useCarrito();
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<PedidoDeTexto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dictado = useDictado((dicho) => setTexto((t) => `${t.trim()}${t.trim() ? ', ' : ''}${dicho}`));

  const interpretar = useMutation({
    mutationFn: () => interpretarPedidoEscrito(texto.trim()),
    onSuccess: (r) => {
      setError(null);
      setResultado(r);
    },
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo armar el pedido. Revisá tu conexión e intentá de nuevo.'),
  });

  if (resultado) {
    return (
      <Revision
        resultado={resultado}
        onVolver={() => setResultado(null)}
        onAgregar={(items) => {
          if (onAgregar) onAgregar(items);
          else for (const x of items) carrito.agregar(paraElCarrito(x.producto), x.cantidad);
          onCerrar();
        }}
      />
    );
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (texto.trim().length >= 2) interpretar.mutate();
      }}
    >
      {error && <Alerta tipo="error">{error}</Alerta>}
      <label htmlFor="pedido-escrito" className="text-[13px] text-tinta-2">
        Escribí o dictá lo que necesitás, como se lo dirías a un vendedor. Yo lo traduzco a productos del catálogo y vos lo revisás antes de agregarlo.
      </label>
      <div className="relative">
        <textarea
          id="pedido-escrito"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={800}
          rows={4}
          placeholder={EJEMPLO}
          className="w-full resize-none rounded-chico border border-borde bg-superficie p-3 pr-14 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:text-[13.5px]"
        />
        {dictado.disponible && (
          <button
            type="button"
            onClick={dictado.alternar}
            aria-label={dictado.escuchando ? 'Dejar de escuchar' : 'Dictar el pedido con la voz'}
            aria-pressed={dictado.escuchando}
            className={`absolute right-2 bottom-2 flex size-11 cursor-pointer items-center justify-center rounded-full border-0 transition-colors ${dictado.escuchando ? 'animate-pulse bg-error text-white' : 'bg-acento-fondo text-acento'}`}
          >
            <Icono nombre="microfono" tamano={20} grosor={2} />
          </button>
        )}
      </div>
      {dictado.escuchando && <p role="status" className="m-0 text-[12.5px] font-semibold text-error">Te escucho… decime tu pedido.</p>}
      <div className="flex justify-end gap-2.5">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" disabled={texto.trim().length < 2} cargando={interpretar.isPending}>
          Armar mi pedido
        </Boton>
      </div>
    </form>
  );
}

/**
 * «Pedí escribiendo o hablando»: una barra del catálogo que abre un cuadro donde el comercio cuenta qué necesita con sus
 * palabras. Solo se ofrece si el servidor tiene activado el asistente (clave de la API de Anthropic).
 * Con `onAgregar`, lo propuesto va a otro lado (la toma de pedido del preventista) en vez del carrito del comercio.
 */
export function PedidoPorTexto({ onAgregar, titulo = 'Pedí escribiendo o hablando' }: { onAgregar?: (items: ItemsPropuestos) => void; titulo?: string } = {}) {
  const capacidades = useQuery({ queryKey: ['sugerencias', 'capacidades'], queryFn: obtenerCapacidades, staleTime: 300_000 });
  const [abierto, setAbierto] = useState(false);
  if (!capacidades.data?.pedidoPorTexto) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-tarjeta border border-dashed border-acento/50 bg-acento-fondo/50 px-4 py-3 text-left transition-colors hover:bg-acento-fondo"
      >
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-acento text-white">
          <Icono nombre="microfono" tamano={18} grosor={2} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-[14.5px] font-bold">{titulo}</span>
          <span className="truncate text-[12.5px] text-apagado">{EJEMPLO}</span>
        </span>
      </button>
      {abierto && (
        <Modal titulo={onAgregar ? 'Dictá el pedido del comercio' : 'Armá tu pedido con tus palabras'} onCerrar={() => setAbierto(false)} ancho={560}>
          <CuadroDePedido onCerrar={() => setAbierto(false)} onAgregar={onAgregar} />
        </Modal>
      )}
    </>
  );
}
