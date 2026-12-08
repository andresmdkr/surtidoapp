import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { listarCatalogo, listarCategorias, type ProductoCatalogo } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { obtenerComercio } from '../../api/comercios';
import { crearPedido, ultimoParaRepetir, type LineaParaRepetir } from '../../api/pedidos';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { EstadoVacio } from '../../componentes/EstadoVacio';
import { PedidoPorTexto } from '../../componentes/catalogo/PedidoPorTexto';
import { Miniatura, SelectorCantidad } from '../../componentes/PedidosUi';
import { VolverA } from '../../componentes/VolverA';
import { Encabezado } from '../../layout/Encabezado';
import { describirFechaDeEntrega } from '../../utilidades/dias';
import { describirPresentacion, formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { calcularTotales } from '../../utilidades/iva';

/** Una línea del pedido que se está tomando: el producto con el precio que vio el preventista y la cantidad. */
interface Linea {
  producto: ProductoCatalogo;
  cantidad: number;
}

interface CambioDePrecio {
  productoId: number;
  nombre: string;
  precioAnterior: string;
  precioActual: string;
}

/** Productos que se muestran por tanda (con «Ver más» se suman otros tantos). */
const POR_TANDA = 20;

/** Una línea del último pedido, con la forma de un producto del catálogo (lo que usa esta pantalla). */
const aProducto = (l: LineaParaRepetir): ProductoCatalogo => ({
  id: l.productoId,
  codigo: l.codigo,
  nombre: l.nombre,
  descripcion: null,
  imagenUrl: l.imagenUrl,
  categoriaId: null,
  categoriaNombre: null,
  unidadVenta: l.unidadVenta,
  unidadesPorBulto: l.unidadesPorBulto,
  precio: l.precio,
  alicuotaIva: l.alicuotaIva,
  precioNeto: l.precio,
  disponibilidad: l.disponibilidad,
});

/**
 * Borrador del pedido guardado en el celular (por usuario y comercio): si se recarga la página o se corta la señal,
 * lo cargado no se pierde. Se borra al enviar. Si el navegador no deja guardar, la pantalla funciona igual.
 */
interface Borrador {
  lineas: Linea[];
  observaciones: string;
  clave: string;
}
const claveBorrador = (usuarioId: number | undefined, comercioId: number): string => `surtido:tomar-pedido:${usuarioId ?? 0}:${comercioId}`;
function leerBorrador(clave: string): Borrador | null {
  try {
    const crudo = localStorage.getItem(clave);
    const datos = crudo ? (JSON.parse(crudo) as Partial<Borrador>) : null;
    return datos && Array.isArray(datos.lineas) ? { lineas: datos.lineas, observaciones: datos.observaciones ?? '', clave: datos.clave ?? nuevaClave() } : null;
  } catch {
    return null;
  }
}
function guardarBorrador(clave: string, borrador: Borrador | null): void {
  try {
    if (borrador && borrador.lineas.length > 0) localStorage.setItem(clave, JSON.stringify(borrador));
    else localStorage.removeItem(clave);
  } catch {
    // sin almacenamiento disponible: el borrador simplemente no se guarda
  }
}

/** Identifica este envío: si se corta la señal y se reintenta, el servidor devuelve el mismo pedido en vez de duplicarlo. */
function nuevaClave(): string {
  return (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
}


/**
 * Toma de pedido «a nombre de» un comercio: la usa el preventista en la visita (o el vendedor por teléfono).
 * Es una sola pantalla: buscar productos, sumar cantidades y enviar. El pedido queda como hecho por ese comercio
 * y registrado con quién lo cargó; el servidor valida todo igual que cuando pide el propio comercio.
 */
export function TomarPedido() {
  const comercioId = Number(useParams().id);
  const { perfil } = useAuth();
  const llaveBorrador = claveBorrador(perfil?.id, comercioId);
  const [inicial] = useState(() => leerBorrador(llaveBorrador));
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [buscar, setBuscar] = useState('');
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [limite, setLimite] = useState(POR_TANDA);
  const [lineas, setLineas] = useState<Linea[]>(inicial?.lineas ?? []);
  const [observaciones, setObservaciones] = useState(inicial?.observaciones ?? '');
  const [clave, setClave] = useState(() => inicial?.clave ?? nuevaClave());
  const [enviado, setEnviado] = useState(false);
  // Cada cambio queda guardado en el celular hasta que se envía el pedido.
  useEffect(() => {
    if (!enviado) guardarBorrador(llaveBorrador, { lineas, observaciones, clave });
  }, [llaveBorrador, lineas, observaciones, clave, enviado]);
  const [aviso, setAviso] = useState<{ titulo: string; detalle: string[] } | null>(null);

  const comercio = useQuery({ queryKey: ['comercio', comercioId], queryFn: () => obtenerComercio(comercioId), enabled: Number.isInteger(comercioId) });
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const ultimo = useQuery({ queryKey: ['pedidos', 'repetir', comercioId], queryFn: () => ultimoParaRepetir(comercioId), enabled: Number.isInteger(comercioId) });

  /** Suma al pedido lo que el asistente entendió del pedido dictado (ya revisado por el preventista). */
  function sumarPropuesta(items: { producto: ProductoCatalogo; cantidad: number }[]): void {
    setLineas((actuales) => {
      const resultado = [...actuales];
      for (const x of items) {
        const i = resultado.findIndex((l) => l.producto.id === x.producto.id);
        if (i >= 0) resultado[i] = { ...resultado[i]!, cantidad: resultado[i]!.cantidad + x.cantidad };
        else resultado.push({ producto: x.producto, cantidad: x.cantidad });
      }
      return resultado;
    });
  }

  /** Suma al pedido las líneas del último pedido del comercio, con los precios de hoy. */
  function repetirUltimo(): void {
    const u = ultimo.data;
    if (!u?.pedido) return;
    setLineas((actuales) => {
      const resultado = [...actuales];
      for (const l of u.lineas) {
        const i = resultado.findIndex((x) => x.producto.id === l.productoId);
        if (i >= 0) resultado[i] = { ...resultado[i]!, cantidad: Math.max(resultado[i]!.cantidad, l.cantidad) };
        else resultado.push({ producto: aProducto(l), cantidad: l.cantidad });
      }
      return resultado;
    });
    setAviso(
      u.omitidos.length > 0
        ? { titulo: `Cargamos el pedido #${u.pedido.numero}, salvo productos que ya no están en el catálogo:`, detalle: u.omitidos }
        : null,
    );
  }
  const productos = useQuery({
    queryKey: ['catalogo', 'tomar-pedido', buscar, categoriaId, limite],
    queryFn: () => listarCatalogo({ buscar: buscar.trim() || undefined, categoriaId, limite }),
    placeholderData: keepPreviousData,
  });

  const cantidadDe = (id: number): number => lineas.find((l) => l.producto.id === id)?.cantidad ?? 0;
  const fijarCantidad = (producto: ProductoCatalogo, cantidad: number): void =>
    setLineas((actuales) => {
      if (cantidad <= 0) return actuales.filter((l) => l.producto.id !== producto.id);
      if (actuales.some((l) => l.producto.id === producto.id)) return actuales.map((l) => (l.producto.id === producto.id ? { ...l, cantidad } : l));
      return [...actuales, { producto, cantidad }];
    });

  const totales = calcularTotales(lineas.map((l) => ({ precio: l.producto.precio, cantidad: l.cantidad, alicuotaIva: l.producto.alicuotaIva })));

  const enviar = useMutation({
    mutationFn: () =>
      crearPedido({
        comercioId,
        lineas: lineas.map((l) => ({ productoId: l.producto.id, cantidad: l.cantidad, precioEsperado: l.producto.precio })),
        observaciones: observaciones.trim() || null,
        claveIdempotencia: clave,
      }),
    onSuccess: async (pedido) => {
      setEnviado(true);
      guardarBorrador(llaveBorrador, null);
      setClave(nuevaClave());
      await Promise.all(['pedidos', 'comercio', 'comercios'].map((k) => cliente.invalidateQueries({ queryKey: [k] })));
      navegar(`/pedidos/${pedido.id}`, { replace: true, state: { aviso: `Listo: enviamos el pedido #${pedido.numero} de ${pedido.comercio.nombre}.` } });
    },
    onError: (error) => {
      // Si cambió un precio mientras se tomaba el pedido, se actualiza y se avisa antes de volver a enviar.
      if (error instanceof ErrorApi && error.codigo === 'PRECIOS_ACTUALIZADOS') {
        const cambios = error.detalles as unknown as CambioDePrecio[];
        setLineas((actuales) => actuales.map((l) => {
          const cambio = cambios.find((c) => c.productoId === l.producto.id);
          return cambio ? { ...l, producto: { ...l.producto, precio: cambio.precioActual } } : l;
        }));
        setAviso({ titulo: 'Cambiaron algunos precios. Ya los actualizamos: revisá el total y volvé a enviar.', detalle: cambios.map((c) => `${c.nombre}: de ${formatearMoneda(c.precioAnterior)} a ${formatearMoneda(c.precioActual)}`) });
      } else {
        setAviso({ titulo: error instanceof ErrorApi ? error.message : 'No se pudo enviar el pedido. Revisá la conexión: no se perdió nada, podés volver a intentar.', detalle: [] });
      }
    },
  });

  if (comercio.isError) {
    return (
      <>
        <VolverA a="/comercios" texto="Comercios" />
        <EstadoVacio icono="comercios" titulo="No encontramos ese comercio">Puede que no esté en tu cartera.</EstadoVacio>
      </>
    );
  }

  const c = comercio.data;
  const vencido = c?.cuenta ? Number(c.cuenta.vencido) : 0;

  return (
    <>
      <VolverA a={`/comercios/${comercioId}`} texto={c?.nombre ?? 'Comercio'} />
      <Encabezado
        titulo={c ? `Pedido para ${c.nombre}` : 'Tomar pedido'}
        subtitulo={c?.zonaDetalle?.proximaEntrega ? `Se entrega el ${describirFechaDeEntrega(c.zonaDetalle.proximaEntrega).toLowerCase()} (zona ${c.zonaDetalle.nombre}).` : 'Buscá los productos y sumá las cantidades.'}
      />

      {vencido > 0 && <Alerta tipo="aviso">Tiene una deuda vencida de {formatearMoneda(vencido)}: el pedido puede quedar a revisar hasta que la distribuidora lo autorice.</Alerta>}
      {c?.cuenta?.excedido && <Alerta tipo="aviso">Ya superó su límite de crédito.</Alerta>}
      {aviso && (
        <Alerta tipo="aviso">
          <p className="m-0 font-semibold">{aviso.titulo}</p>
          {aviso.detalle.length > 0 && <ul className="m-0 mt-1 list-disc pl-5">{aviso.detalle.map((d) => <li key={d}>{d}</li>)}</ul>}
        </Alerta>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Productos" className="flex min-w-0 flex-col gap-3">
          <PedidoPorTexto titulo="Dictá o escribí el pedido del comercio" onAgregar={sumarPropuesta} />
          <Campo etiqueta="Buscar producto" placeholder="Nombre o código" value={buscar} onChange={(e) => { setBuscar(e.target.value); setLimite(POR_TANDA); }} autoComplete="off" />
          <div role="group" aria-label="Categorías" className="-mx-4 flex gap-5 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
            {[{ id: null as number | null, nombre: 'Todo' }, ...(categorias.data ?? [])].map((c) => {
              const activa = c.id === categoriaId;
              return (
                <button
                  key={c.id ?? 'todo'}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => { setCategoriaId(c.id); setLimite(POR_TANDA); }}
                  className={`shrink-0 cursor-pointer border-0 border-b-2 bg-transparent px-0.5 pt-1 pb-1.5 text-[14px] whitespace-nowrap transition-colors ${activa ? 'border-tinta font-semibold text-tinta' : 'border-transparent font-medium text-tinta-3 hover:text-tinta'}`}
                >
                  {c.nombre}
                </button>
              );
            })}
          </div>
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 rounded-tarjeta border border-linea bg-superficie p-0 px-4">
            {productos.data?.datos.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <Miniatura url={p.imagenUrl} nombre={p.nombre} tamano={40} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[13.5px] font-semibold">{p.nombre}</p>
                  <p className="m-0 text-[12px] text-apagado">
                    {describirPresentacion(p.unidadVenta, p.unidadesPorBulto)} · {formatearMoneda(p.precio)}
                    {p.precioNormal && <span className="ml-1 text-exito">en oferta</span>}
                  </p>
                </div>
                {cantidadDe(p.id) > 0 ? (
                  <SelectorCantidad nombre={p.nombre} cantidad={cantidadDe(p.id)} onCambiar={(n) => fijarCantidad(p, n)} onQuitar={() => fijarCantidad(p, 0)} compacto />
                ) : (
                  <Boton variante="secundario" className="h-8 px-3" onClick={() => fijarCantidad(p, 1)} aria-label={`Agregar ${p.nombre}`}>
                    Agregar
                  </Boton>
                )}
              </li>
            ))}
            {productos.data && productos.data.datos.length === 0 && <li className="py-4 text-[13px] text-apagado">No hay productos con ese nombre.</li>}
          </ul>
          {productos.data && productos.data.total > productos.data.datos.length && (
            <Boton variante="secundario" cargando={productos.isFetching} onClick={() => setLimite((n) => Math.min(n + POR_TANDA, 200))}>
              Ver más productos (quedan {productos.data.total - productos.data.datos.length})
            </Boton>
          )}
        </section>

        {/* En el celular el resumen queda al final de la lista: esta barra fija muestra el total y lleva hasta ahí. */}
        {lineas.length > 0 && (
          <button
            type="button"
            onClick={() => document.getElementById('resumen-del-pedido')?.scrollIntoView({ behavior: 'smooth' })}
            className="fixed right-4 bottom-[calc(74px+env(safe-area-inset-bottom))] left-4 z-20 flex h-[52px] cursor-pointer items-center justify-between rounded-full border-0 bg-oscuro px-5 text-[14.5px] font-semibold text-white shadow-[0_8px_24px_rgba(14,26,43,0.35)] lg:hidden"
          >
            <span>{lineas.length} {lineas.length === 1 ? 'producto' : 'productos'} · {formatearMoneda(totales.total / 100)}</span>
            <span>Revisar y enviar ↓</span>
          </button>
        )}

        <aside id="resumen-del-pedido" aria-label="Resumen del pedido" className="flex flex-col gap-3 self-start rounded-tarjeta border border-linea bg-superficie p-5 lg:sticky lg:top-4">
          <h2 className="m-0 text-[15px] font-semibold">Pedido</h2>
          {ultimo.data?.pedido && (
            <Boton variante="secundario" onClick={repetirUltimo}>
              Repetir el último pedido (#{ultimo.data.pedido.numero} del {formatearFecha(ultimo.data.pedido.creadoEn)})
            </Boton>
          )}
          {lineas.length === 0 ? (
            <p className="m-0 text-[13px] text-apagado">Todavía no agregaste productos. Lo que cargues queda guardado en este dispositivo hasta que lo envíes.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-[13px]">
              {lineas.map((l) => (
                <li key={l.producto.id} className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0">{l.producto.nombre}</span>
                    <span className="shrink-0 font-semibold">{formatearMoneda(Number(l.producto.precio) * l.cantidad)}</span>
                  </div>
                  {/* Se cambia la cantidad o se saca el producto desde el resumen (con una unidad, el «−» es un tacho). */}
                  <div className="self-start"><SelectorCantidad nombre={l.producto.nombre} cantidad={l.cantidad} onCambiar={(n) => fijarCantidad(l.producto, n)} onQuitar={() => fijarCantidad(l.producto, 0)} compacto /></div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-between border-t border-linea pt-3 text-[15px] font-bold">
            <span>Total</span>
            <span>{formatearMoneda(totales.total / 100)}</span>
          </div>
          <label htmlFor="observaciones" className="text-[12.5px] font-semibold text-tinta-2">Observaciones (opcional)</label>
          <textarea id="observaciones" rows={2} maxLength={500} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Por ejemplo: entregar por la mañana" className="w-full resize-y rounded-chico border border-borde bg-superficie px-3 py-2 text-[13px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15" />
          <Boton anchoCompleto disabled={lineas.length === 0 || !c} cargando={enviar.isPending} onClick={() => { setAviso(null); enviar.mutate(); }}>
            Enviar pedido
          </Boton>
        </aside>
      </div>
    </>
  );
}
