import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ETIQUETA_TIPO_MOVIMIENTO, listarAlertas, listarMovimientos, type AlertaStock, type FiltrosMovimientos, type TipoMovimiento } from '../../api/stock';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Pestanas } from '../../componentes/Pestanas';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFechaHora, nombreDeUnidad } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { Existencias } from './ExistenciasStock';
import { MovimientoFormulario, type ProductoElegido } from './MovimientoFormulario';

const LIMITE = 25;
type Pestana = 'alertas' | 'existencias' | 'movimientos';

const TONO_TIPO: Record<TipoMovimiento, 'exito' | 'neutro' | 'aviso' | 'acento'> = {
  ingreso: 'exito',
  devolucion: 'acento',
  ajuste: 'aviso',
  egreso_pedido: 'neutro',
};

const productoDe = (a: AlertaStock): ProductoElegido => ({ id: a.id, nombre: a.nombre, codigo: a.codigo, stock: a.stock, stockReservado: a.stockReservado, unidadVenta: a.unidadVenta, unidadesPorBulto: a.unidadesPorBulto });

/** Lo que sale por día y cuánto conviene pedir, calculado con las ventas de los últimos 30 días. */
const ritmo = (a: AlertaStock): string => (a.ventaDiaria > 0 ? `Vende ${String(a.ventaDiaria).replace('.', ',')} por día${a.diasDeStock !== null ? ` · alcanza ${a.diasDeStock === 0 ? 'menos de un día' : `${a.diasDeStock} ${a.diasDeStock === 1 ? 'día' : 'días'}`}` : ''}` : 'Sin ventas en 30 días');

/** Qué tan urgente es reponer: rojo si alcanza 3 días o menos (o ya no hay), amarillo hasta 7 días, normal si hay margen. */
const colorUrgencia = (a: AlertaStock): string => (a.sinStock || (a.diasDeStock !== null && a.diasDeStock <= 3) ? 'font-semibold text-error' : a.diasDeStock !== null && a.diasDeStock <= 7 ? 'font-semibold text-aviso' : 'text-apagado');

function TablaAlertas({ alertas, onIngresar }: { alertas: AlertaStock[]; onIngresar: (a: AlertaStock) => void }) {
  const esMovil = useEsMovil();
  if (esMovil) {
    return (
      <ListaMovil etiqueta="Productos con stock bajo">
        {alertas.map((a) => (
          <FilaMovil
            key={a.id}
            onClick={() => onIngresar(a)}
            ariaLabel={`Ingresar mercadería de ${a.nombre}`}
            titulo={a.nombre}
            subtitulo={[a.codigo, a.categoriaNombre].filter(Boolean).join(' · ')}
            etiquetas={
              <>
                {a.sinStock ? <Insignia tono="error">Sin stock</Insignia> : <Insignia tono="aviso">Stock bajo</Insignia>}
                <span className="text-[12px] text-apagado">Mínimo {a.stockMinimo}{a.stockReservado > 0 ? ` · reservado ${a.stockReservado}` : ''}</span>
                <span className={`w-full text-[12px] ${colorUrgencia(a)}`}>{ritmo(a)}{a.sugerido > 0 ? ` · conviene pedir ${a.sugerido} ${nombreDeUnidad(a.unidadVenta, a.sugerido)}` : ''}</span>
              </>
            }
            final={a.stock}
            finalDetalle={nombreDeUnidad(a.unidadVenta, a.stock)}
          />
        ))}
      </ListaMovil>
    );
  }
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="Productos con stock bajo" className="min-w-[920px]">
        <div role="row" className="grid grid-cols-[minmax(0,1fr)_90px_100px_90px_110px_210px_110px] gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
          <span role="columnheader">Producto</span>
          <span role="columnheader" className="text-right">Stock</span>
          <span role="columnheader" className="text-right">Reservado</span>
          <span role="columnheader" className="text-right">Mínimo</span>
          <span role="columnheader">Estado</span>
          <span role="columnheader">Conviene pedir</span>
          <span role="columnheader" className="sr-only">Acciones</span>
        </div>
        {alertas.map((a) => (
          <div role="row" key={a.id} className="grid h-[54px] grid-cols-[minmax(0,1fr)_90px_100px_90px_110px_210px_110px] items-center gap-3.5 border-b border-linea-2 text-[13.5px]">
            <div role="cell" className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold">{a.nombre}</span>
              <span className="truncate text-[11.5px] text-apagado">{[a.codigo, a.categoriaNombre].filter(Boolean).join(' · ')}</span>
            </div>
            <span role="cell" className="flex flex-col items-end gap-0.5 text-right"><span className="font-semibold">{a.stock}</span><span className="text-[11px] font-normal text-apagado">{nombreDeUnidad(a.unidadVenta, a.stock)}</span></span>
            <span role="cell" className="text-right text-tinta-3">{a.stockReservado}</span>
            <span role="cell" className="text-right text-tinta-3">{a.stockMinimo}</span>
            <div role="cell">{a.sinStock ? <Insignia tono="error">Sin stock</Insignia> : <Insignia tono="aviso">Stock bajo</Insignia>}</div>
            <div role="cell" className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold">{a.sugerido > 0 ? `${a.sugerido} ${nombreDeUnidad(a.unidadVenta, a.sugerido)}` : '—'}</span>
              <span className={`truncate text-[11px] ${colorUrgencia(a)}`}>{ritmo(a)}</span>
            </div>
            <div role="cell" className="text-right">
              <Boton variante="secundario" className="h-8 px-3" aria-label={`Ingresar mercadería de ${a.nombre}`} onClick={() => onIngresar(a)}>
                Ingresar
              </Boton>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Movimientos() {
  const esMovil = useEsMovil();
  const [buscar, setBuscar] = useState('');
  const [tipo, setTipo] = useState<TipoMovimiento | ''>('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pagina, setPagina] = useState(1);
  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros: FiltrosMovimientos = { pagina, limite: LIMITE, buscar: buscarDiferido, tipo, desde, hasta };
  const movimientos = useQuery({ queryKey: ['stock', 'movimientos', filtros], queryFn: () => listarMovimientos(filtros), placeholderData: keepPreviousData });
  const reiniciar = <T,>(fijar: (v: T) => void) => (v: T): void => {
    fijar(v);
    setPagina(1);
  };
  const rangoInvalido = Boolean(desde && hasta && desde > hasta);

  return (
    <>
      <BuscadorYFiltros
        etiqueta="Buscar producto"
        placeholder="Buscar por producto o código"
        valor={buscar}
        onCambio={reiniciar(setBuscar)}
        filtrosActivos={[tipo, desde, hasta].filter(Boolean).length}
        onLimpiar={() => {
          setTipo('');
          setDesde('');
          setHasta('');
          setPagina(1);
        }}
        filtros={
          <>
            <div className="w-[190px]">
              <Selector etiqueta="Tipo" etiquetaOculta={!esMovil} value={tipo} onChange={(e) => reiniciar(setTipo)(e.target.value as TipoMovimiento | '')}>
                <option value="">Todos los tipos</option>
                {(Object.keys(ETIQUETA_TIPO_MOVIMIENTO) as TipoMovimiento[]).map((t) => (
                  <option key={t} value={t}>
                    {ETIQUETA_TIPO_MOVIMIENTO[t]}
                  </option>
                ))}
              </Selector>
            </div>
            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-tinta-2">
              Desde
              <input type="date" value={desde} onChange={(e) => reiniciar(setDesde)(e.target.value)} className="h-10 rounded-chico border border-borde bg-superficie px-3 text-[13.5px] font-normal" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-tinta-2">
              Hasta
              <input type="date" value={hasta} onChange={(e) => reiniciar(setHasta)(e.target.value)} className="h-10 rounded-chico border border-borde bg-superficie px-3 text-[13.5px] font-normal" />
            </label>
          </>
        }
      />
      {rangoInvalido && <Alerta tipo="aviso">La fecha “desde” es posterior a “hasta”: no va a haber resultados.</Alerta>}
      {movimientos.isError && <Alerta tipo="error">No se pudieron cargar los movimientos.</Alerta>}

      {esMovil ? (
        <>
          {movimientos.isLoading && <CargandoFilas />}
          {movimientos.data && movimientos.data.datos.length > 0 && (
            <ListaMovil etiqueta="Movimientos de stock">
              {movimientos.data.datos.map((m) => (
                <FilaMovil
                  key={m.id}
                  titulo={m.producto.nombre}
                  subtitulo={[formatearFechaHora(m.fecha), m.pedidoNumero ? `Pedido #${m.pedidoNumero}` : null, m.tipo === 'egreso_pedido' ? null : m.motivo, m.usuarioNombre ? `por ${m.usuarioNombre}` : null].filter(Boolean).join(' · ')}
                  etiquetas={<Insignia tono={TONO_TIPO[m.tipo]}>{ETIQUETA_TIPO_MOVIMIENTO[m.tipo]}</Insignia>}
                  final={<span className={m.cantidad > 0 ? 'text-exito' : 'text-[#a3262b]'}>{m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}</span>}
                  finalDetalle={`Stock ${m.stockResultante}`}
                />
              ))}
            </ListaMovil>
          )}
        </>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Movimientos de stock" className="min-w-[860px]">
            <div role="row" className="grid grid-cols-[130px_minmax(0,1fr)_130px_80px_100px_minmax(0,1fr)] gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
              <span role="columnheader">Fecha</span>
              <span role="columnheader">Producto</span>
              <span role="columnheader">Tipo</span>
              <span role="columnheader" className="text-right">Cantidad</span>
              <span role="columnheader" className="text-right" title="Stock que quedó en el producto después de este movimiento">Stock</span>
              <span role="columnheader">Detalle</span>
            </div>
            {movimientos.isLoading && <CargandoFilas />}
            {movimientos.data?.datos.map((m) => (
              <div role="row" key={m.id} className="grid min-h-[54px] grid-cols-[130px_minmax(0,1fr)_130px_80px_100px_minmax(0,1fr)] items-center gap-3.5 border-b border-linea-2 py-1.5 text-[13px]">
                <span role="cell" className="text-tinta-3">{formatearFechaHora(m.fecha)}</span>
                <div role="cell" className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{m.producto.nombre}</span>
                  <span className="text-[11.5px] text-apagado">{m.producto.codigo}</span>
                </div>
                <div role="cell"><Insignia tono={TONO_TIPO[m.tipo]}>{ETIQUETA_TIPO_MOVIMIENTO[m.tipo]}</Insignia></div>
                <span role="cell" className={`text-right font-semibold ${m.cantidad > 0 ? 'text-exito' : 'text-[#a3262b]'}`}>
                  {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}
                </span>
                <span role="cell" className="text-right">{m.stockResultante}</span>
                <span role="cell" className="min-w-0 truncate text-tinta-3" title={m.motivo ?? undefined}>
                  {/* En una entrega de pedido el motivo repite lo que ya dice la etiqueta de tipo. */}
                  {[m.pedidoNumero ? `Pedido #${m.pedidoNumero}` : null, m.tipo === 'egreso_pedido' ? null : m.motivo, m.usuarioNombre ? `por ${m.usuarioNombre}` : null].filter(Boolean).join(' · ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {movimientos.data?.datos.length === 0 && <EstadoVacio icono="stock" titulo="No hay movimientos con esos filtros">Probá con otro rango de fechas u otro producto.</EstadoVacio>}
      <Paginacion pagina={pagina} limite={LIMITE} total={movimientos.data?.total ?? 0} onCambiar={setPagina} />
    </>
  );
}

/** Stock: alertas de stock bajo, existencias (cuánto hay de cada producto y cuáles rotan poco) y el historial de movimientos, con el alta de ingresos, devoluciones y ajustes. */
export function StockPagina() {
  const [pestana, setPestana] = useState<Pestana>('alertas');
  const [formulario, setFormulario] = useState<{ producto?: ProductoElegido } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const alertas = useQuery({ queryKey: ['stock', 'alertas'], queryFn: listarAlertas });
  const cantidadAlertas = alertas.data?.total ?? 0;

  const abrir = (producto?: ProductoElegido): void => {
    setAviso(null);
    setFormulario(producto ? { producto } : {});
  };

  return (
    <>
      <Encabezado titulo="Stock" subtitulo={alertas.data ? (cantidadAlertas === 0 ? 'Todos los productos están por encima de su mínimo.' : `${cantidadAlertas} ${cantidadAlertas === 1 ? 'producto necesita' : 'productos necesitan'} reposición.`) : 'Movimientos y alertas de stock mínimo.'} />

      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pestanas<Pestana>
          etiqueta="Secciones de stock"
          pestanas={[
            { id: 'alertas', texto: `Alertas${alertas.data ? ` (${cantidadAlertas})` : ''}` },
            { id: 'existencias', texto: 'Existencias' },
            { id: 'movimientos', texto: 'Movimientos' },
          ]}
          activa={pestana}
          onCambiar={setPestana}
        />
        <BotonFlotante texto="Registrar movimiento" onClick={() => abrir()} />
      </div>

      <section role="tabpanel" id={`panel-${pestana}`} aria-labelledby={`pestana-${pestana}`} className="flex flex-col gap-3">
        {pestana === 'alertas' ? (
          <>
            {alertas.isLoading && <CargandoFilas />}
            {alertas.isError && <Alerta tipo="error">No se pudieron cargar las alertas.</Alerta>}
            {alertas.data && alertas.data.datos.length > 0 && <TablaAlertas alertas={alertas.data.datos} onIngresar={(a) => abrir(productoDe(a))} />}
            {alertas.data && alertas.data.datos.length === 0 && <EstadoVacio icono="check" titulo="Sin alertas de stock">Ningún producto activo está en o por debajo de su stock mínimo.</EstadoVacio>}
          </>
        ) : pestana === 'existencias' ? (
          <Existencias onIngresar={(p) => abrir(p)} />
        ) : (
          <Movimientos />
        )}
      </section>

      {formulario && (
        <MovimientoFormulario
          productoInicial={formulario.producto}
          onCerrar={() => setFormulario(null)}
          onRegistrado={(lote) => {
            setFormulario(null);
            const [unico] = lote.resultados;
            const omitidos = lote.sinCambios.length > 0 ? ` No se tocaron ${lote.sinCambios.length === 1 ? 'un producto' : `${lote.sinCambios.length} productos`} cuyo stock ya coincidía: ${lote.sinCambios.map((p) => p.nombre).join(', ')}.` : '';
            setAviso(
              lote.resultados.length === 1 && unico
                ? `Listo: “${unico.producto.nombre}” pasó de ${unico.stockAnterior} a ${unico.stockNuevo}.${omitidos}`
                : `Listo: registramos el movimiento de ${lote.resultados.length} productos.${omitidos}`,
            );
          }}
        />
      )}
    </>
  );
}
