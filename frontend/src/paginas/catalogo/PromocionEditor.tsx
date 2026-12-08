import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Producto } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { crearPromocion, crearPromocionesEnLote, subirImagenDePromocion } from '../../api/promociones';
import type { Campana } from '../../api/catalogo';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CampoDeAfiche, useVistaPrevia } from '../../componentes/CampoDeAfiche';
import { Campo } from '../../componentes/Campo';
import { CarruselDeCampanas } from '../../componentes/catalogo/CarruselDeCampanas';
import { descuentoDe } from '../../componentes/Oferta';
import { Encabezado } from '../../layout/Encabezado';
import { VolverA } from '../../componentes/VolverA';
import { hoyArgentina, sumarDiasAFecha } from '../../utilidades/dias';
import { formatearMoneda, parsearImporte } from '../../utilidades/formato';
import { comoTexto, precioConDescuento } from '../../utilidades/ofertas';
import { CamposDeVigencia } from './CamposDeVigencia';
import { SelectorDeProductos } from './SelectorDeProductos';

const DESCUENTOS_RAPIDOS = [5, 10, 15, 20, 25, 30] as const;
const aNumero = (texto: string): number => Number(texto.trim().replace(',', '.'));
const descuentoValido = (texto: string): boolean => texto.trim() !== '' && Number.isFinite(aNumero(texto)) && aNumero(texto) >= 1 && aNumero(texto) <= 95;

type Errores = Partial<Record<'productos' | 'descuento' | 'precio' | 'desde' | 'hasta' | 'titulo' | 'general', string>>;

function Paso({ numero, titulo, ayuda, children }: { numero: number; titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 p-4 lg:border lg:border-linea lg:bg-transparent lg:p-5">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-oscuro text-[13px] font-bold text-white">
          {numero}
        </span>
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-[16px] font-semibold">{titulo}</h2>
          {ayuda && <p className="m-0 text-[13px] text-tinta-3">{ayuda}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * Armar una promoción de punta a punta en una sola pantalla: 1) elegir los productos con casillas, 2) cuánto se
 * descuenta, 3) cuándo rige y 4) cómo la ve el comercio (nombre y afiche, con vista previa). Con un solo producto se puede
 * fijar el precio de oferta; con varios, un porcentaje para todos.
 */
export function PromocionEditor() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const hoy = hoyArgentina();
  const [seleccion, setSeleccion] = useState<Map<number, Producto>>(new Map());
  const [descuento, setDescuento] = useState('');
  const [precio, setPrecio] = useState('');
  const [titulo, setTitulo] = useState('');
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(sumarDiasAFecha(hoy, 6));
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errores, setErrores] = useState<Errores>({});

  const productos = [...seleccion.values()];
  const unico = productos.length === 1 ? productos[0]! : null;
  const pct = descuentoValido(descuento) ? aNumero(descuento) : null;
  const precioFinal = parsearImporte(precio);
  const limpiar = (campo: keyof Errores): void => setErrores((e) => ({ ...e, [campo]: undefined, general: undefined }));

  // Con un solo producto el porcentaje y el precio se calculan entre sí; con varios solo hay porcentaje.
  const cambiarDescuento = (texto: string): void => {
    setDescuento(texto);
    limpiar('descuento');
    const p = aNumero(texto);
    if (unico && texto.trim() !== '' && Number.isFinite(p) && p > 0 && p < 100) setPrecio(comoTexto(precioConDescuento(unico.precio, p)));
  };
  const cambiarPrecio = (texto: string): void => {
    setPrecio(texto);
    limpiar('precio');
    const valor = parsearImporte(texto);
    if (unico && valor) setDescuento(String(Math.max(0, descuentoDe(unico.precio, valor))));
  };
  const cambiarSeleccion = (nueva: Map<number, Producto>): void => {
    setSeleccion(nueva);
    limpiar('productos');
    // Si pasa a haber un solo producto con un descuento escrito, se calcula su precio.
    if (nueva.size === 1 && pct !== null) setPrecio(comoTexto(precioConDescuento([...nueva.values()][0]!.precio, pct)));
    if (nueva.size !== 1) setPrecio('');
  };

  // Lo que se va a pagar por cada producto, con el descuento (o el precio) elegido.
  const filas = productos.map((p) => {
    const nuevo = unico && precioFinal ? Number(precioFinal) : pct !== null ? precioConDescuento(p.precio, pct) : null;
    return { producto: p, precio: nuevo };
  });
  const sinEfecto = filas.filter((f) => f.precio !== null && (f.precio >= Number(f.producto.precio) || f.precio <= 0));

  const vistaDelAfiche = useVistaPrevia(archivo);
  const ejemplo: Campana = {
    clave: 'ejemplo',
    titulo: titulo.trim() || unico?.nombre || 'Nombre de la promoción',
    imagenUrl: vistaDelAfiche,
    descuentoMin: pct ?? (unico && precioFinal ? descuentoDe(unico.precio, precioFinal) : 10),
    descuentoMax: pct ?? (unico && precioFinal ? descuentoDe(unico.precio, precioFinal) : 10),
    hasta,
    cantidadProductos: Math.max(1, productos.length),
    fotos: productos.flatMap((p) => (p.imagenUrl ? [p.imagenUrl] : [])).slice(0, 4),
  };

  const crear = useMutation({
    mutationFn: async () => {
      const nombre = titulo.trim() || null;
      const lista = unico
        ? [await crearPromocion({ productoId: unico.id, precioPromocional: precioFinal ?? String(precioConDescuento(unico.precio, pct!)), desde, hasta, titulo: nombre })]
        : await crearPromocionesEnLote({ productoIds: productos.map((p) => p.id), descuento: pct!, titulo: nombre, desde, hasta });
      let errorImagen = false;
      if (archivo) {
        try {
          await subirImagenDePromocion(lista[0]!.lote ? { lote: lista[0]!.lote } : { id: lista[0]!.id }, archivo);
        } catch {
          errorImagen = true;
        }
      }
      return { lista, errorImagen };
    },
    onSuccess: async ({ lista, errorImagen }) => {
      // La lista de promociones y lo que ve el comercio (catálogo, campañas) se vuelven a pedir.
      await Promise.all(['promociones', 'catalogo'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      const primera = lista[0]!;
      const que = lista.length > 1 ? `${lista.length} productos en oferta${titulo.trim() ? ` («${titulo.trim()}»)` : ''}` : `${primera.producto.nombre} en oferta`;
      const cuando = primera.estado === 'programada' ? ` desde el ${primera.desde.split('-').reverse().join('/')}` : '';
      navegar('/promociones', {
        state: {
          aviso: { tipo: errorImagen ? 'aviso' : 'exito', texto: `Listo: ${que}${cuando}.${errorImagen ? ' No se pudo subir el afiche: probá de nuevo editando la promoción.' : ''}` },
          pestana: primera.estado === 'programada' ? 'programadas' : 'vigentes',
        },
      });
    },
    onError: (e) => {
      if (e instanceof ErrorApi) {
        const porCampo: Errores = {};
        for (const d of e.detalles ?? []) {
          if (d.campo === 'descuento') porCampo.descuento = d.mensaje;
          else if (d.campo === 'precioPromocional') porCampo.precio = d.mensaje;
          else if (d.campo === 'desde' || d.campo === 'hasta' || d.campo === 'titulo') porCampo[d.campo] = d.mensaje;
          else if (d.campo === 'productoIds' || d.campo === 'productoId') porCampo.productos = d.mensaje;
        }
        setErrores({ ...porCampo, general: e.message });
      } else setErrores({ general: 'No se pudo crear la promoción. Intentá de nuevo.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    const nuevos: Errores = {};
    if (productos.length === 0) nuevos.productos = 'Elegí al menos un producto';
    if (unico && precioFinal) {
      if (Number(precioFinal) <= 0) nuevos.precio = 'Escribí el precio de oferta';
      else if (Number(precioFinal) >= Number(unico.precio)) nuevos.precio = `Tiene que ser menor al precio normal (${formatearMoneda(unico.precio)})`;
    } else if (pct === null) nuevos.descuento = descuento.trim() === '' ? 'Indicá el descuento' : 'Tiene que ser entre 1 y 95';
    else if (sinEfecto.length > 0) nuevos.descuento = `Con ese descuento el precio no baja en ${sinEfecto.length === 1 ? sinEfecto[0]!.producto.nombre : `${sinEfecto.length} productos`}`;
    if (!desde) nuevos.desde = 'Indicá desde cuándo';
    if (!hasta) nuevos.hasta = 'Indicá hasta cuándo';
    else if (desde && hasta < desde) nuevos.hasta = 'No puede ser antes del inicio';
    else if (hasta < hoy) nuevos.hasta = 'La fecha de fin ya pasó';
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) {
      document.querySelector('[role=alert]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    crear.mutate();
  };

  const resumen = productos.length === 0 ? 'Elegí los productos' : `${productos.length} ${productos.length === 1 ? 'producto' : 'productos'}${pct !== null ? ` · −${pct}%` : ''}`;

  return (
    <>
      <VolverA a="/promociones" texto="Promociones" />
      <Encabezado titulo="Nueva promoción" subtitulo="Elegí los productos, el descuento y las fechas. Los comercios la ven apenas empieza." />

      <form onSubmit={enviar} noValidate className="flex max-w-3xl flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

        <Paso numero={1} titulo="¿Qué productos entran?" ayuda="Tildá los que quieras. Podés filtrar por categoría o etiqueta y elegir todos los resultados de una vez.">
          <SelectorDeProductos seleccion={seleccion} onCambiar={cambiarSeleccion} error={errores.productos} />
          {productos.length > 0 && (
            <details className="rounded-chico bg-superficie lg:border lg:border-linea">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-[13.5px] font-semibold">
                <span>
                  {productos.length} {productos.length === 1 ? 'elegido' : 'elegidos'}
                </span>
                <span className="text-[12.5px] font-normal text-acento">Ver y revisar</span>
              </summary>
              <ul aria-label="Productos elegidos" className="m-0 flex max-h-56 list-none flex-col divide-y divide-linea-2 overflow-y-auto border-t border-linea p-0">
                {filas.map(({ producto, precio: nuevo }) => (
                  <li key={producto.id} className="flex items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{producto.nombre}</span>
                      <span className="text-[12px] text-apagado">
                        {nuevo === null ? (
                          formatearMoneda(producto.precio)
                        ) : (
                          <>
                            <s>{formatearMoneda(producto.precio)}</s> → <strong className={nuevo >= Number(producto.precio) ? 'text-error' : 'text-exito'}>{formatearMoneda(nuevo)}</strong>
                          </>
                        )}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Sacar ${producto.nombre} de la promoción`}
                      onClick={() => {
                        const nueva = new Map(seleccion);
                        nueva.delete(producto.id);
                        cambiarSeleccion(nueva);
                      }}
                      className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-apagado hover:bg-suave hover:text-error"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Paso>

        <Paso numero={2} titulo="¿Cuánto se descuenta?" ayuda={unico ? 'Con un solo producto podés poner el porcentaje o directamente el precio de oferta.' : 'El mismo porcentaje para todos: cada producto queda con su propio precio, redondeado al peso.'}>
          <div className={unico ? 'grid grid-cols-2 gap-3' : ''}>
            <Campo etiqueta="Descuento (%)" inputMode="decimal" placeholder="Ej.: 15" value={descuento} onChange={(e) => cambiarDescuento(e.target.value)} error={errores.descuento} />
            {unico && <Campo etiqueta="o precio de oferta" inputMode="decimal" placeholder="Ej.: 21900" value={precio} onChange={(e) => cambiarPrecio(e.target.value)} error={errores.precio} ayuda={`Normal: ${formatearMoneda(unico.precio)} (IVA incluido)`} />}
          </div>
          <div role="group" aria-label="Descuentos frecuentes" className="flex flex-wrap items-center gap-2">
            {DESCUENTOS_RAPIDOS.map((d) => {
              const elegido = pct === d;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={elegido}
                  onClick={() => cambiarDescuento(String(d))}
                  className={`h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-medium transition-colors ${elegido ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
                >
                  {d}%
                </button>
              );
            })}
          </div>
          {sinEfecto.length > 0 && <p className="m-0 text-[12.5px] text-error">Con ese descuento el precio no baja en {sinEfecto.length === 1 ? 'un producto' : `${sinEfecto.length} productos`}: probá con un descuento mayor.</p>}
        </Paso>

        <Paso numero={3} titulo="¿Cuándo rige?">
          <CamposDeVigencia
            desde={desde}
            hasta={hasta}
            hoy={hoy}
            errorDesde={errores.desde}
            errorHasta={errores.hasta}
            onDesde={(f) => {
              setDesde(f);
              limpiar('desde');
            }}
            onHasta={(f) => {
              setHasta(f);
              limpiar('hasta');
            }}
          />
        </Paso>

        <Paso numero={4} titulo="¿Cómo la ve el comercio?" ayuda="Es opcional: sin nombre se usa el del producto (o «Ofertas»), y sin afiche se arma con las fotos de los productos.">
          <Campo etiqueta="Nombre de la promoción" maxLength={80} placeholder="Ej.: Semana de las gaseosas" value={titulo} onChange={(e) => setTitulo(e.target.value)} error={errores.titulo} />
          <CampoDeAfiche actual={null} archivo={archivo} quitar={false} onElegir={setArchivo} onQuitar={() => undefined} />
          <div className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold text-tinta-2">Así se ve en el inicio del comercio</span>
            <div aria-hidden="true" ref={(el) => el?.setAttribute('inert', '')} className="pointer-events-none max-w-[300px]">
              <CarruselDeCampanas campanas={[ejemplo]} />
            </div>
          </div>
        </Paso>

        <div className="sticky bottom-[calc(59px+env(safe-area-inset-bottom))] z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-linea bg-superficie px-4 py-3 shadow-[0_-6px_14px_-8px_rgba(0,0,0,0.18)] lg:bottom-0 lg:mx-0 lg:rounded-chico lg:border">
          <span className="text-[13.5px] font-semibold text-tinta-2">{resumen}</span>
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={() => navegar('/promociones')}>
              Cancelar
            </Boton>
            <Boton type="submit" cargando={crear.isPending}>
              Crear promoción
            </Boton>
          </div>
        </div>
      </form>
    </>
  );
}
