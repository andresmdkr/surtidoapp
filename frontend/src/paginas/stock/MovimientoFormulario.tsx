import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { listarProductos } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { registrarLote, type ResultadoLote } from '../../api/stock';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { nombreDeUnidad } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';

export interface ProductoElegido {
  id: number;
  nombre: string;
  codigo: string | null;
  stock: number;
  stockReservado: number;
  /** Unidad en la que se cuenta el stock (caja, pack…) y cuántas unidades trae cada una. */
  unidadVenta: string;
  unidadesPorBulto: number;
}

/** `correccion` es un ajuste en el que se escribe cuánto sumar o restar (en la base queda como `ajuste`). */
type Tipo = 'ingreso' | 'devolucion' | 'ajuste' | 'correccion';

interface Props {
  /** Producto ya elegido (por ejemplo, al tocar "Ingresar" en una alerta). */
  productoInicial?: ProductoElegido | undefined;
  tipoInicial?: Tipo;
  onCerrar: () => void;
  onRegistrado: (resultado: ResultadoLote, tipo: Tipo) => void;
}

interface Linea {
  producto: ProductoElegido;
  /** Lo que escribió la persona: cantidad que entra (ingreso, devolución) o stock contado (ajuste). */
  valor: string;
}

function BuscadorDeProducto({ elegidos, onElegir }: { elegidos: number[]; onElegir: (p: ProductoElegido) => void }) {
  const [texto, setTexto] = useState('');
  const buscar = useDebounce(texto.trim(), 250);
  const resultados = useQuery({
    queryKey: ['productos', 'selector', buscar],
    queryFn: () => listarProductos({ buscar, limite: 8, estado: 'activos' }),
    enabled: buscar.length >= 2,
  });
  return (
    <div className="flex flex-col gap-2">
      <Campo etiqueta="Agregar producto" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscá por nombre o código" autoComplete="off" role="combobox" aria-expanded={buscar.length >= 2} aria-controls="resultados-producto" />
      {buscar.length >= 2 && (
        <ul id="resultados-producto" role="listbox" aria-label="Productos encontrados" className="m-0 flex max-h-48 list-none flex-col overflow-y-auto rounded-chico border border-borde p-0">
          {resultados.isLoading && <li className="px-3 py-2.5 text-[13px] text-apagado">Buscando…</li>}
          {resultados.data?.datos.length === 0 && <li className="px-3 py-2.5 text-[13px] text-apagado">No hay productos con ese nombre.</li>}
          {resultados.data?.datos.map((p) => {
            const yaEsta = elegidos.includes(p.id);
            return (
              <li key={p.id} role="option" aria-selected="false">
                <button
                  type="button"
                  disabled={yaEsta}
                  onClick={() => {
                    onElegir({ id: p.id, nombre: p.nombre, codigo: p.codigo, stock: p.stock, stockReservado: p.stockReservado, unidadVenta: p.unidadVenta, unidadesPorBulto: p.unidadesPorBulto });
                    setTexto('');
                  }}
                  className="flex w-full items-center justify-between gap-3 border-b border-linea-2 px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-suave-2 disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.nombre}</span>
                    <span className="text-[11.5px] text-apagado">{p.codigo ?? 'Sin código'}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-apagado">{yaEsta ? 'Ya agregado' : `Stock ${p.stock}`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const entero = (texto: string): number | null => (/^\d{1,7}$/.test(texto.trim()) ? Number(texto.trim()) : null);
/** Entero con signo ("+5", "-3"); sirve para la corrección. */
const enteroConSigno = (texto: string): number | null => (/^[+-]?\d{1,7}$/.test(texto.trim()) ? Number(texto.trim()) : null);

/**
 * Registro manual de stock: ingreso de mercadería, devolución o ajuste por inventario, de uno o de varios productos
 * en un solo movimiento. En un ajuste no se escribe cuánto sumar o restar sino cuánto hay realmente (el stock contado).
 */
export function MovimientoFormulario({ productoInicial, tipoInicial = 'ingreso', onCerrar, onRegistrado }: Props) {
  const cliente = useQueryClient();
  const [tipo, setTipo] = useState<Tipo>(tipoInicial);
  const [lineas, setLineas] = useState<Linea[]>(productoInicial ? [{ producto: productoInicial, valor: '' }] : []);
  const [motivo, setMotivo] = useState('');
  const [errores, setErrores] = useState<{ lineas: Record<number, string>; lista?: string; motivo?: string; general?: string }>({ lineas: {} });
  const esAjuste = tipo === 'ajuste';
  const esCorreccion = tipo === 'correccion';
  const tipoApi = esCorreccion ? 'ajuste' : tipo;
  const requiereMotivo = esAjuste || esCorreccion;

  const registrar = useMutation({
    mutationFn: () =>
      registrarLote({
        tipo: tipoApi,
        ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
        lineas: lineas.map((l) => (esAjuste ? { productoId: l.producto.id, stockContado: entero(l.valor)! } : esCorreccion ? { productoId: l.producto.id, cantidad: enteroConSigno(l.valor)! } : { productoId: l.producto.id, cantidad: entero(l.valor)! })),
      }),
    onSuccess: async (resultado) => {
      await Promise.all(['stock', 'productos', 'catalogo'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      onRegistrado(resultado, tipoApi);
    },
    onError: (error) => {
      if (error instanceof ErrorApi) {
        if (error.detalles?.length) {
          const porLinea: Record<number, string> = {};
          let general: string | undefined;
          for (const d of error.detalles) {
            const m = /^lineas\.(\d+)\./.exec(d.campo);
            if (m) porLinea[Number(m[1])] = d.mensaje;
            else general = d.mensaje;
          }
          return setErrores({ lineas: porLinea, ...(general ? { general } : {}) });
        }
        return setErrores({ lineas: {}, general: error.message });
      }
      setErrores({ lineas: {}, general: 'No se pudo registrar el movimiento. Intentá de nuevo.' });
    },
  });

  const cambiarValor = (indice: number, valor: string): void => {
    setLineas((actuales) => actuales.map((l, i) => (i === indice ? { ...l, valor } : l)));
    setErrores((e) => ({ ...e, lineas: { ...e.lineas, [indice]: '' }, general: undefined }));
  };

  function enviar(e: FormEvent): void {
    e.preventDefault();
    const nuevos: typeof errores = { lineas: {} };
    if (lineas.length === 0) nuevos.lista = 'Agregá al menos un producto';
    lineas.forEach((l, i) => {
      const n = entero(l.valor);
      if (esAjuste) {
        if (n === null) nuevos.lineas[i] = 'Escribí cuántas unidades hay realmente (0 o más)';
        else if (n < l.producto.stockReservado) nuevos.lineas[i] = `No puede ser menos de lo reservado para pedidos (${l.producto.stockReservado})`;
      } else if (esCorreccion) {
        const d = enteroConSigno(l.valor);
        if (d === null || d === 0) nuevos.lineas[i] = 'Escribí cuánto sumar o restar, por ejemplo 5 o -3';
        else if (l.producto.stock + d < 0) nuevos.lineas[i] = `No podés restar más de lo que hay (${l.producto.stock})`;
        else if (l.producto.stock + d < l.producto.stockReservado) nuevos.lineas[i] = `No puede quedar menos de lo reservado para pedidos (${l.producto.stockReservado})`;
      } else if (n === null || n < 1) nuevos.lineas[i] = 'Escribí una cantidad entera, mayor a cero';
    });
    if (requiereMotivo && motivo.trim().length < 3) nuevos.motivo = 'Un ajuste necesita un motivo, por ejemplo “inventario físico”';
    if (esAjuste && lineas.length > 0 && Object.keys(nuevos.lineas).length === 0 && lineas.every((l) => entero(l.valor) === l.producto.stock)) {
      nuevos.lista = 'En ningún producto cambia el stock: lo contado coincide con lo que figura en el sistema.';
    }
    setErrores(nuevos);
    if (!nuevos.lista && !nuevos.motivo && Object.values(nuevos.lineas).every((m) => !m)) registrar.mutate();
  }

  const cantidadLineas = lineas.length;

  return (
    <Modal titulo="Registrar movimiento de stock" etiqueta="Stock" onCerrar={onCerrar} ancho={680}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Selector etiqueta="Tipo de movimiento" value={tipo} onChange={(e) => { setTipo(e.target.value as Tipo); setErrores({ lineas: {} }); setLineas((ls) => ls.map((l) => ({ ...l, valor: '' }))); }}>
            <option value="ingreso">Ingreso de mercadería</option>
            <option value="devolucion">Devolución de un comercio</option>
            <option value="ajuste">Ajuste de inventario (stock contado)</option>
            <option value="correccion">Corrección de stock (sumar o restar)</option>
          </Selector>
          <Campo etiqueta={requiereMotivo ? 'Motivo' : 'Motivo u observación'} value={motivo} onChange={(e) => { setMotivo(e.target.value); setErrores((x) => ({ ...x, motivo: undefined })); }} error={errores.motivo} maxLength={300} placeholder={requiereMotivo ? 'Inventario físico, rotura, vencimiento…' : 'Opcional: remito, proveedor…'} autoComplete="off" />
        </div>

        {esCorreccion && <p className="m-0 text-[12.5px] leading-relaxed text-apagado">Escribí <strong>cuánto sumar o restar</strong> a cada producto: un número positivo suma (por ejemplo 5) y uno negativo resta (por ejemplo -3). Sirve para corregir mermas, roturas o un error de carga.</p>}
        {esAjuste && <p className="m-0 text-[12.5px] leading-relaxed text-apagado">En un ajuste cargás <strong>lo que contaste en el depósito</strong> y el sistema calcula la diferencia. El stock del sistema incluye la mercadería reservada para pedidos confirmados, que sigue estando físicamente.</p>}

        <p className="m-0 text-[12.5px] leading-relaxed text-apagado">Las cantidades se cargan en la <strong>unidad en la que vendés cada producto</strong> (packs, cajas, displays…), la misma en la que se muestra el stock. Si un pack trae 6 unidades, ingresar 10 packs son 60 unidades.</p>

        <BuscadorDeProducto elegidos={lineas.map((l) => l.producto.id)} onElegir={(p) => { setLineas((ls) => [...ls, { producto: p, valor: '' }]); setErrores((x) => ({ ...x, lista: undefined })); }} />

        {errores.lista && <p role="alert" className="m-0 text-[12.5px] text-error">{errores.lista}</p>}

        {cantidadLineas > 0 && (
          <ul aria-label="Productos del movimiento" className="m-0 flex max-h-[34vh] list-none flex-col divide-y divide-linea-2 overflow-y-auto rounded-chico border border-linea p-0">
            {lineas.map((l, i) => {
              const n = entero(l.valor);
              const diferencia = esCorreccion ? enteroConSigno(l.valor) : null;
              const nuevo = esCorreccion ? (diferencia === null || diferencia === 0 ? null : l.producto.stock + diferencia) : n === null ? null : esAjuste ? n : l.producto.stock + n;
              return (
                <li key={l.producto.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-2.5">
                  <div className="min-w-[180px] flex-1">
                    <p className="m-0 truncate text-[13.5px] font-semibold">{l.producto.nombre}</p>
                    <p className="m-0 text-[12px] text-apagado">
                      {l.producto.codigo ?? 'Sin código'} · En el sistema {l.producto.stock} {nombreDeUnidad(l.producto.unidadVenta, l.producto.stock)}
                      {l.producto.stockReservado > 0 ? ` (reservado ${l.producto.stockReservado})` : ''}
                    </p>
                    {nuevo !== null && !errores.lineas[i] && (
                      <p className="m-0 text-[12px] text-acento-tinta">
                        {esAjuste && nuevo === l.producto.stock ? 'Sin cambios' : <>Pasa de <strong>{l.producto.stock}</strong> a <strong>{nuevo}</strong></>}
                      </p>
                    )}
                    {nuevo !== null && !errores.lineas[i] && l.producto.unidadesPorBulto > 1 && <p className="m-0 text-[11.5px] text-apagado">Cada {l.producto.unidadVenta} trae {l.producto.unidadesPorBulto} unidades · {nuevo * l.producto.unidadesPorBulto} unidades en total</p>}
                    {errores.lineas[i] && <p role="alert" className="m-0 text-[12px] text-error">{errores.lineas[i]}</p>}
                  </div>
                  <div className="w-[130px]">
                    <Campo etiqueta={`${esAjuste ? 'Stock contado' : esCorreccion ? 'Sumar o restar' : 'Cantidad'} (${nombreDeUnidad(l.producto.unidadVenta, 2)})`} inputMode={esCorreccion ? 'text' : 'numeric'} value={l.valor} onChange={(e) => cambiarValor(i, e.target.value)} aria-label={`${esAjuste ? 'Stock contado' : esCorreccion ? 'Sumar o restar' : 'Cantidad'} de ${l.producto.nombre}`} />
                  </div>
                  <Boton variante="fantasma" className="mt-6 h-10 px-2.5" aria-label={`Quitar ${l.producto.nombre}`} onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>
                    Quitar
                  </Boton>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-center justify-between gap-2.5 border-t border-linea pt-4">
          <span className="text-[12.5px] text-apagado">{cantidadLineas === 0 ? 'Todavía no agregaste productos' : `${cantidadLineas} ${cantidadLineas === 1 ? 'producto' : 'productos'}`}</span>
          <div className="flex gap-2.5">
            <Boton variante="secundario" onClick={onCerrar}>
              Cancelar
            </Boton>
            <Boton type="submit" cargando={registrar.isPending}>
              {cantidadLineas > 1 ? `Registrar ${cantidadLineas} productos` : 'Registrar'}
            </Boton>
          </div>
        </div>
      </form>
    </Modal>
  );
}
