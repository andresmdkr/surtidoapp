import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { actualizarPrecios, listarCategorias, listarTodosLosProductosActivos, type Producto } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { VolverA } from '../../componentes/VolverA';
import { Encabezado } from '../../layout/Encabezado';
import { describirPresentacion, formatearMoneda } from '../../utilidades/formato';
import { calcularPrecioNuevo, describirAjuste, MODOS_AJUSTE, normalizarPrecio, parsearNumero, PASOS_REDONDEO, variacionPorcentual, type ModoAjuste, type SentidoRedondeo } from '../../utilidades/precios';

type Alcance = 'todos' | 'categorias' | 'elegir';

const formatearVariacion = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} %`;
const aTexto = (precio: string): string => precio.replace('.', ',');

function Paso({ numero, titulo, ayuda, children }: { numero: number; titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 p-5 lg:border lg:border-linea lg:bg-transparent">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-oscuro text-[13px] font-semibold text-white">
          {numero}
        </span>
        <div className="flex flex-col">
          <h2 className="m-0 text-[15px] font-semibold">{titulo}</h2>
          {ayuda && <span className="text-[12.5px] text-apagado">{ayuda}</span>}
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * Actualización de precios de varios productos: se eligen los productos (todos, por categoría o a mano), se indica el
 * aumento (porcentaje o monto) y el redondeo, se revisan los precios nuevos —y se corrige a mano el que no guste— y
 * recién al confirmar se aplican.
 */
export function ActualizarPrecios() {
  const cliente = useQueryClient();
  const productos = useQuery({ queryKey: ['productos', 'todos-activos'], queryFn: listarTodosLosProductosActivos });
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });

  const [alcance, setAlcance] = useState<Alcance>('todos');
  const [categoriasElegidas, setCategoriasElegidas] = useState<Set<number>>(new Set());
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [busqueda, setBusqueda] = useState('');
  const [modo, setModo] = useState<ModoAjuste>('aumentar_pct');
  const [valorTexto, setValorTexto] = useState('');
  const [paso, setPaso] = useState(0);
  const [sentido, setSentido] = useState<SentidoRedondeo>('cercano');
  const [manual, setManual] = useState<Record<number, string>>({});
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<number | null>(null);

  const valor = parsearNumero(valorTexto);
  const esPorcentaje = modo === 'aumentar_pct' || modo === 'bajar_pct';
  const descripcionAjuste = valor !== null ? describirAjuste({ modo, valor }, { paso, sentido }) : '';

  const seleccionados: Producto[] = useMemo(() => {
    const todos = productos.data ?? [];
    if (alcance === 'todos') return todos;
    if (alcance === 'categorias') return todos.filter((p) => p.categoriaId !== null && categoriasElegidas.has(p.categoriaId));
    return todos.filter((p) => elegidos.has(p.id));
  }, [productos.data, alcance, categoriasElegidas, elegidos]);

  const filas = useMemo(
    () =>
      seleccionados.map((p) => {
        const calculado = valor === null ? p.precio : calcularPrecioNuevo(p.precio, { modo, valor }, { paso, sentido });
        const escrito = manual[p.id];
        const nuevo = escrito === undefined ? calculado : normalizarPrecio(escrito);
        return { producto: p, calculado, escrito, nuevo, cambia: nuevo !== null && Number(nuevo) !== Number(p.precio), invalido: nuevo === null || Number(nuevo) <= 0 };
      }),
    [seleccionados, valor, modo, paso, sentido, manual],
  );
  const cambian = filas.filter((f) => f.cambia && !f.invalido);
  const invalidas = filas.filter((f) => f.invalido).length;
  const promedio = cambian.length === 0 ? 0 : cambian.reduce((s, f) => s + variacionPorcentual(f.producto.precio, f.nuevo!), 0) / cambian.length;
  const hayManuales = Object.keys(manual).length > 0;

  const aplicar = useMutation({
    mutationFn: () => actualizarPrecios(cambian.map((f) => ({ productoId: f.producto.id, precio: f.nuevo! })), descripcionAjuste || 'Cambio manual de precios'),
    onSuccess: async (r) => {
      setConfirmando(false);
      setError(null);
      setHecho(r.actualizados);
      setManual({});
      await Promise.all(['productos', 'producto', 'catalogo'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
    },
    onError: (e) => {
      setConfirmando(false);
      setError(e instanceof ErrorApi ? e.message : 'No se pudieron actualizar los precios. Intentá de nuevo.');
    },
  });

  const alternar = (conjunto: Set<number>, id: number): Set<number> => {
    const copia = new Set(conjunto);
    if (copia.has(id)) copia.delete(id);
    else copia.add(id);
    return copia;
  };
  const coincidencias = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return (productos.data ?? []).filter((p) => !texto || p.nombre.toLowerCase().includes(texto) || (p.codigo ?? '').toLowerCase().includes(texto)).slice(0, 40);
  }, [productos.data, busqueda]);

  const volver = <VolverA a="/catalogo" texto="Catálogo y precios" />;

  if (hecho !== null) {
    return (
      <>
        {volver}
        <Encabezado titulo="Actualizar precios" />
        <Alerta tipo="exito">
          {hecho === 0 ? 'No había precios para cambiar.' : `Listo: actualizamos el precio de ${hecho} ${hecho === 1 ? 'producto' : 'productos'}.`} Los pedidos que ya enviaron los comercios conservan el precio con el que se hicieron.
        </Alerta>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link to="/catalogo" className="inline-flex h-11 items-center justify-center rounded-chico bg-oscuro px-4 text-[14px] font-semibold text-white no-underline hover:bg-oscuro-hover hover:text-white lg:h-10 lg:text-[13px]">
            Volver al catálogo
          </Link>
          <Boton variante="secundario" onClick={() => setHecho(null)}>
            Hacer otra actualización
          </Boton>
        </div>
      </>
    );
  }

  return (
    <>
      {volver}
      <Encabezado titulo="Actualizar precios" subtitulo="Cambiá el precio de varios productos a la vez. Nada se guarda hasta que confirmes." />

      {error && <Alerta tipo="error">{error}</Alerta>}
      {productos.isError && <Alerta tipo="error">No se pudieron cargar los productos. Revisá tu conexión e intentá de nuevo.</Alerta>}

      <Paso numero={1} titulo="¿Qué productos?" ayuda={productos.data ? `${productos.data.length} productos activos` : undefined}>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="sr-only">Alcance del cambio</legend>
          {(
            [
              ['todos', 'Todos los productos'],
              ['categorias', 'Por categoría'],
              ['elegir', 'Elegir productos'],
            ] as const
          ).map(([id, texto]) => (
            <label key={id} className="flex min-h-10 items-center gap-2.5 text-[14px]">
              <input type="radio" name="alcance" checked={alcance === id} onChange={() => setAlcance(id)} className="size-4 accent-acento" />
              {texto}
            </label>
          ))}
        </fieldset>

        {alcance === 'categorias' && (
          <div className="flex flex-col gap-1 border-t border-linea pt-3">
            {categorias.data?.length === 0 && <p className="m-0 text-[13px] text-apagado">Todavía no hay categorías.</p>}
            {categorias.data?.map((c) => (
              <label key={c.id} className="flex min-h-10 items-center gap-2.5 text-[14px]">
                <input type="checkbox" checked={categoriasElegidas.has(c.id)} onChange={() => setCategoriasElegidas((s) => alternar(s, c.id))} className="size-4 accent-acento" />
                {c.nombre}
                <span className="text-[12px] text-apagado">({c.cantidadProductos})</span>
              </label>
            ))}
          </div>
        )}

        {alcance === 'elegir' && (
          <div className="flex flex-col gap-2 border-t border-linea pt-3">
            <input
              type="search"
              aria-label="Buscar producto para agregar"
              placeholder="Buscar por nombre o código"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="h-11 w-full rounded-chico border border-borde bg-superficie px-3.5 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]"
            />
            <div className="flex items-center justify-between text-[12.5px] text-apagado">
              <span>{elegidos.size === 0 ? 'Ninguno elegido todavía' : `${elegidos.size} ${elegidos.size === 1 ? 'elegido' : 'elegidos'}`}</span>
              <span className="flex gap-3">
                <button type="button" onClick={() => setElegidos((s) => new Set([...s, ...coincidencias.map((p) => p.id)]))} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento">
                  Marcar los {coincidencias.length} de la búsqueda
                </button>
                {elegidos.size > 0 && (
                  <button type="button" onClick={() => setElegidos(new Set())} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento">
                    Quitar todos
                  </button>
                )}
              </span>
            </div>
            <ul className="m-0 flex max-h-72 list-none flex-col overflow-y-auto p-0">
              {coincidencias.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-11 items-center gap-2.5 border-b border-linea-2 text-[14px]">
                    <input type="checkbox" checked={elegidos.has(p.id)} onChange={() => setElegidos((s) => alternar(s, p.id))} className="size-4 shrink-0 accent-acento" />
                    <span className="min-w-0 flex-1 truncate">{p.nombre}</span>
                    <span className="text-[12.5px] text-apagado">{formatearMoneda(p.precio)}</span>
                  </label>
                </li>
              ))}
              {coincidencias.length === 0 && <li className="py-3 text-[13px] text-apagado">No hay productos con esa búsqueda.</li>}
            </ul>
          </div>
        )}
      </Paso>

      <Paso numero={2} titulo="¿Cómo cambia el precio?" ayuda="Los precios incluyen IVA.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Selector etiqueta="Qué querés hacer" value={modo} onChange={(e) => setModo(e.target.value as ModoAjuste)}>
            {MODOS_AJUSTE.map((m) => (
              <option key={m.id} value={m.id}>
                {m.etiqueta}
              </option>
            ))}
          </Selector>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="valor-ajuste" className="text-[12.5px] font-semibold text-tinta-2">
              {esPorcentaje ? 'Porcentaje (%)' : 'Monto en pesos ($)'}
            </label>
            <input
              id="valor-ajuste"
              inputMode="decimal"
              placeholder={esPorcentaje ? 'Por ejemplo 10' : 'Por ejemplo 500'}
              value={valorTexto}
              onChange={(e) => setValorTexto(e.target.value)}
              aria-invalid={valorTexto !== '' && valor === null ? true : undefined}
              className="h-11 w-full rounded-chico border border-borde bg-superficie px-3 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 aria-[invalid=true]:border-error lg:h-10 lg:text-[13.5px]"
            />
            {valorTexto !== '' && valor === null && <span role="alert" className="text-[12px] text-error">Escribí un número, por ejemplo 10 o 12,5.</span>}
          </div>
          <Selector etiqueta="Redondear a" value={String(paso)} onChange={(e) => setPaso(Number(e.target.value))}>
            {PASOS_REDONDEO.map((p) => (
              <option key={p} value={p}>
                {p === 0 ? 'Sin redondeo' : `Múltiplos de $${p.toLocaleString('es-AR')}`}
              </option>
            ))}
          </Selector>
          <Selector etiqueta="Redondeo" value={sentido} disabled={paso === 0} onChange={(e) => setSentido(e.target.value as SentidoRedondeo)}>
            <option value="cercano">Al más cercano</option>
            <option value="arriba">Hacia arriba</option>
            <option value="abajo">Hacia abajo</option>
          </Selector>
        </div>
      </Paso>

      <Paso numero={3} titulo="Revisá los precios nuevos" ayuda="Si algún precio no te gusta, corregilo directamente en su casilla.">
        {productos.isLoading && <CargandoFilas filas={4} />}
        {productos.data && filas.length === 0 && (
          <EstadoVacio icono="catalogo" titulo="Todavía no hay productos elegidos">
            {alcance === 'categorias' ? 'Marcá al menos una categoría arriba.' : alcance === 'elegir' ? 'Buscá y marcá los productos que querés cambiar.' : 'No hay productos activos.'}
          </EstadoVacio>
        )}
        {filas.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span>
                <strong>{cambian.length}</strong> de {filas.length} {filas.length === 1 ? 'producto cambia' : 'productos cambian'}
                {cambian.length > 0 && <span className="text-apagado"> · variación promedio {formatearVariacion(promedio)}</span>}
              </span>
              {hayManuales && (
                <button type="button" onClick={() => setManual({})} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento">
                  Descartar mis correcciones a mano
                </button>
              )}
            </div>
            <ul aria-label="Precios nuevos" className="m-0 flex list-none flex-col p-0">
              {filas.map((f) => (
                <li key={f.producto.id} className="flex flex-col gap-2 border-t border-linea-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[14px] font-semibold">{f.producto.nombre}</span>
                    <span className="truncate text-[12px] text-apagado">{[describirPresentacion(f.producto.unidadVenta, f.producto.unidadesPorBulto), f.producto.categoriaNombre].filter(Boolean).join(' · ')}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-right text-[13px] text-apagado line-through decoration-apagado/50">{formatearMoneda(f.producto.precio)}</span>
                    <span aria-hidden="true" className="text-apagado">
                      →
                    </span>
                    <input
                      inputMode="decimal"
                      aria-label={`Precio nuevo de ${f.producto.nombre}`}
                      aria-invalid={f.invalido || undefined}
                      value={f.escrito ?? aTexto(f.calculado)}
                      onChange={(e) => setManual((m) => ({ ...m, [f.producto.id]: e.target.value }))}
                      className={`h-11 w-28 rounded-chico border bg-superficie px-2.5 text-right text-[15px] font-semibold focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 aria-[invalid=true]:border-error lg:h-9 lg:text-[13.5px] ${f.escrito !== undefined ? 'border-acento' : 'border-borde'}`}
                    />
                    <span className={`w-16 text-right text-[12.5px] font-semibold ${f.invalido ? 'text-error' : f.cambia ? 'text-tinta-2' : 'text-apagado'}`}>
                      {f.invalido ? 'Revisar' : f.cambia ? formatearVariacion(variacionPorcentual(f.producto.precio, f.nuevo!)) : 'Igual'}
                    </span>
                    <button
                      type="button"
                      disabled={f.escrito === undefined}
                      aria-label={`Volver al precio calculado de ${f.producto.nombre}`}
                      title="Volver al precio calculado"
                      onClick={() =>
                        setManual((m) => Object.fromEntries(Object.entries(m).filter(([id]) => Number(id) !== f.producto.id)))
                      }
                      className="size-8 shrink-0 cursor-pointer rounded-chico border-0 bg-transparent text-[16px] text-acento hover:bg-suave disabled:invisible"
                    >
                      ↺
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Paso>

      <div className="sticky bottom-[calc(66px+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t border-linea bg-superficie px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:bottom-0 lg:mx-0 lg:px-0">
        <span className="text-[13px] text-tinta-3">
          {invalidas > 0 ? <span className="text-error">Hay {invalidas} {invalidas === 1 ? 'precio' : 'precios'} para revisar.</span> : cambian.length === 0 ? 'Todavía no hay cambios para aplicar.' : `${cambian.length} ${cambian.length === 1 ? 'precio va' : 'precios van'} a cambiar.`}
        </span>
        <Boton disabled={cambian.length === 0 || invalidas > 0} onClick={() => setConfirmando(true)}>
          Revisar y confirmar
        </Boton>
      </div>

      {confirmando && (
        <Modal titulo="¿Aplicar los precios nuevos?" onCerrar={() => setConfirmando(false)} ancho={440}>
          <p className="m-0 text-[13.5px] text-tinta-3">
            Vas a cambiar el precio de <strong>{cambian.length}</strong> {cambian.length === 1 ? 'producto' : 'productos'} (variación promedio {formatearVariacion(promedio)}). Los comercios van a ver los precios nuevos en el catálogo desde ahora.
          </p>
          <p className="m-0 text-[13px] text-apagado">Los pedidos que ya enviaron los comercios conservan el precio con el que se hicieron; al confirmarlos, el sistema los marca para revisar y te deja actualizarlos a los precios vigentes.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Boton variante="secundario" onClick={() => setConfirmando(false)}>
              Volver
            </Boton>
            <Boton cargando={aplicar.isPending} onClick={() => aplicar.mutate()}>
              Sí, aplicar los precios
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
