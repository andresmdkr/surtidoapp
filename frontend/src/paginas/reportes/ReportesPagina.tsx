import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { descargarReporteCsv, obtenerReporte, type Agrupacion, type Columna, type NombreReporte, type Tabla } from '../../api/reportes';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { EstadoVacio } from '../../componentes/EstadoVacio';
import { GraficoBarras } from '../../componentes/GraficoBarras';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { useEsMovil } from '../../utilidades/useEsMovil';

const REPORTES: { id: NombreReporte; etiqueta: string; descripcion: string }[] = [
  { id: 'ventas', etiqueta: 'Ventas', descripcion: 'Lo vendido (pedidos entregados) en el período, por día, semana o mes.' },
  { id: 'productos', etiqueta: 'Productos', descripcion: 'Los productos más vendidos del período.' },
  { id: 'comercios', etiqueta: 'Comercios', descripcion: 'Cuánto compró cada comercio.' },
  { id: 'zonas', etiqueta: 'Zonas', descripcion: 'Ventas por zona de reparto.' },
  { id: 'preventistas', etiqueta: 'Preventistas', descripcion: 'Lo vendido a la cartera de cada preventista, cuántos pedidos cargó él y su comisión.' },
  { id: 'perdidas', etiqueta: 'Ventas perdidas', descripcion: 'Por qué los pedidos no se pudieron confirmar: sin stock, crédito, precio o deuda.' },
  { id: 'faltantes', etiqueta: 'Faltantes', descripcion: 'Productos que se quisieron pedir y no había: orienta la reposición.' },
];

const hoyIso = (): string => {
  const d = new Date(Date.now() - 3 * 3_600_000); // hora de Argentina
  return d.toISOString().slice(0, 10);
};
const primerDiaDelMes = (iso: string, meses = 0): string => {
  const [a, m] = iso.split('-').map(Number) as [number, number];
  const total = a * 12 + (m - 1) + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
};
const ultimoDiaDelMes = (iso: string): string => {
  const siguiente = primerDiaDelMes(iso, 1);
  return new Date(Date.parse(`${siguiente}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
};
const sumarDias = (iso: string, dias: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/** Etiqueta corta de una barra: día y mes ("01/10") o, si se agrupa por mes, mes y año ("10/26"). */
function etiquetaDelPeriodo(periodo: string, agrupar: string): string {
  const [anio = '', mes = '', dia = ''] = periodo.split('-');
  return agrupar === 'mes' ? `${mes}/${anio.slice(2)}` : `${dia}/${mes}`;
}

const PRESETS = [
  { id: 'mes', etiqueta: 'Este mes', rango: (h: string) => ({ desde: primerDiaDelMes(h), hasta: h }) },
  { id: 'anterior', etiqueta: 'Mes anterior', rango: (h: string) => ({ desde: primerDiaDelMes(h, -1), hasta: ultimoDiaDelMes(primerDiaDelMes(h, -1)) }) },
  { id: '90', etiqueta: 'Últimos 90 días', rango: (h: string) => ({ desde: sumarDias(h, -89), hasta: h }) },
  { id: 'anio', etiqueta: 'Este año', rango: (h: string) => ({ desde: `${h.slice(0, 4)}-01-01`, hasta: h }) },
] as const;

const numero = new Intl.NumberFormat('es-AR');

/** Cuántas barras entran cómodas en el gráfico de ventas. Si el período tiene más, se muestran las últimas. */
const BARRAS_DEL_GRAFICO = 24;

/** Color de una columna que significa algo bueno o malo: lo que se perdió, en rojo; lo que se ganó de comisión, en verde. */
function colorDeColumna(reporte: NombreReporte, c: Columna): string {
  if ((reporte === 'perdidas' || reporte === 'faltantes') && c.clave === 'monto') return ' font-semibold text-error';
  if (reporte === 'preventistas' && c.clave === 'comision') return ' font-semibold text-exito';
  return '';
}

function celda(valor: string | number | null, c: Columna): string {
  if (valor === null || valor === '') return '—';
  if (c.tipo === 'moneda') return formatearMoneda(valor);
  if (c.tipo === 'entero') return numero.format(Number(valor));
  if (c.tipo === 'porcentaje') return `${String(valor).replace('.', ',')} %`;
  // Las fechas llegan como aaaa-mm-dd: en pantalla se muestran dd/mm/aaaa.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(valor))) return formatearFecha(String(valor));
  return String(valor);
}

/** Reportes de ventas con período, tabla, gráfico y exportación a Excel (CSV). */
export function ReportesPagina() {
  const esMovil = useEsMovil();
  const hoy = hoyIso();
  const [nombre, setNombre] = useState<NombreReporte>('ventas');
  const [preset, setPreset] = useState<string>('mes');
  const [rango, setRango] = useState(() => PRESETS[0].rango(hoy));
  const [agrupar, setAgrupar] = useState<Agrupacion>('dia');
  const [exportando, setExportando] = useState(false);
  const [errorExportar, setErrorExportar] = useState<string | null>(null);

  const filtros = { desde: rango.desde, hasta: rango.hasta, agrupar: nombre === 'ventas' ? agrupar : undefined, limite: 100 };
  const reporte = useQuery({ queryKey: ['reportes', nombre, filtros], queryFn: () => obtenerReporte(nombre, filtros), placeholderData: (previo) => previo });
  const periodoInvalido = rango.desde > rango.hasta;
  const info = REPORTES.find((r) => r.id === nombre)!;
  const t: Tabla | undefined = reporte.data?.nombre === nombre ? reporte.data : undefined;

  const exportar = (): void => {
    setExportando(true);
    setErrorExportar(null);
    descargarReporteCsv(nombre, filtros)
      .catch((e) => setErrorExportar(e instanceof ErrorApi ? e.message : 'No se pudo exportar el reporte.'))
      .finally(() => setExportando(false));
  };

  return (
    <>
      <Encabezado titulo="Reportes" subtitulo="Ventas por período, producto, comercio y zona, y por qué se pierden ventas." />

      <Pestanas etiqueta="Reportes" pestanas={REPORTES.map((r) => ({ id: r.id, texto: r.etiqueta }))} activa={nombre} onCambiar={setNombre} />
      <p className="m-0 -mt-2 text-[13px] text-tinta-3">{info.descripcion}</p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período rápido">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => { setPreset(p.id); setRango(p.rango(hoy)); }} className={`h-8 rounded-chico border px-3 text-[12.5px] font-medium ${preset === p.id ? 'border-acento bg-acento-fondo text-acento' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}>
              {p.etiqueta}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-tinta-2">
          Desde
          <input type="date" value={rango.desde} max={rango.hasta} onChange={(e) => { setPreset(''); setRango((r) => ({ ...r, desde: e.target.value })); }} className="h-9 rounded-chico border border-borde bg-superficie px-2.5 text-[13px] font-normal" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-tinta-2">
          Hasta
          <input type="date" value={rango.hasta} min={rango.desde} onChange={(e) => { setPreset(''); setRango((r) => ({ ...r, hasta: e.target.value })); }} className="h-9 rounded-chico border border-borde bg-superficie px-2.5 text-[13px] font-normal" />
        </label>
        {nombre === 'ventas' && (
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-tinta-2">
            Agrupar por
            <select value={agrupar} onChange={(e) => setAgrupar(e.target.value as Agrupacion)} className="h-9 rounded-chico border border-borde bg-superficie px-2.5 text-[13px] font-normal">
              <option value="dia">Día</option>
              <option value="semana">Semana</option>
              <option value="mes">Mes</option>
            </select>
          </label>
        )}
        <div className="ml-auto">
          <Boton variante="secundario" cargando={exportando} disabled={periodoInvalido || !t || t.filas.length === 0} onClick={exportar}>
            Exportar a Excel (CSV)
          </Boton>
        </div>
      </div>

      {periodoInvalido && <Alerta tipo="aviso">La fecha "desde" no puede ser posterior a "hasta".</Alerta>}
      {errorExportar && <Alerta tipo="error">{errorExportar}</Alerta>}
      {reporte.isError && !periodoInvalido && <Alerta tipo="error">{reporte.error instanceof ErrorApi ? reporte.error.message : 'No se pudo cargar el reporte.'}</Alerta>}

      {t && nombre === 'ventas' && t.filas.length > 1 && (
        <>
          <GraficoBarras
            titulo="Ventas del período"
            alto={110}
            barras={t.filas.slice(-BARRAS_DEL_GRAFICO).map((f) => ({ etiqueta: etiquetaDelPeriodo(String(f.periodo), agrupar), valor: Number(f.total), descripcion: `${formatearFecha(String(f.periodo))}: ${formatearMoneda(String(f.total))}` }))}
          />
          {t.filas.length > BARRAS_DEL_GRAFICO && (
            <p className="m-0 -mt-2 text-[12px] text-apagado">
              El gráfico muestra los últimos {BARRAS_DEL_GRAFICO} períodos; la tabla, todos. Para ver el período completo en el gráfico, agrupá por semana o por mes.
            </p>
          )}
        </>
      )}

      {t && t.filas.length > 0 && esMovil && (
        <ul aria-label={t.titulo} className="m-0 -mx-4 flex list-none flex-col p-0">
          {t.filas.map((f, i) => (
            <li key={i} className="border-b border-linea-2 px-4 py-3">
              <p className="m-0 text-[15px] leading-tight font-semibold">{celda(f[t.columnas[0]!.clave] ?? null, t.columnas[0]!)}</p>
              <dl className="m-0 mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                {t.columnas.slice(1).map((col) => (
                  <div key={col.clave} className="flex min-w-0 flex-col">
                    <dt className="text-[10.5px] font-medium tracking-[0.05em] text-apagado uppercase">{col.titulo}</dt>
                    <dd className="m-0 truncate text-[14px] font-medium">{celda(f[col.clave] ?? null, col)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
          {t.totales && (
            <li className="bg-suave-2 px-4 py-3">
              <p className="m-0 text-[13px] font-semibold">Total</p>
              <dl className="m-0 mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
                {t.columnas.filter((col) => t.totales![col.clave] !== undefined).map((col) => (
                  <div key={col.clave} className="flex min-w-0 flex-col">
                    <dt className="text-[10.5px] font-medium tracking-[0.05em] text-apagado uppercase">{col.titulo}</dt>
                    <dd className="m-0 text-[14px] font-semibold">{celda(t.totales![col.clave] ?? null, col)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          )}
        </ul>
      )}

      {t && t.filas.length > 0 && !esMovil && (
        <div className="overflow-x-auto">
          <table aria-label={t.titulo} className="w-full min-w-[560px] border-collapse text-[13px]">
            <caption className="sr-only">{t.titulo}, del {formatearFecha(t.desde)} al {formatearFecha(t.hasta)}</caption>
            <thead>
              <tr className="border-b border-linea text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
                {t.columnas.map((c) => (
                  <th key={c.clave} scope="col" className={`px-2 py-2 ${c.tipo === 'texto' ? 'text-left' : 'text-right'}`}>{c.titulo}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.filas.map((f, i) => (
                <tr key={i} className="border-b border-linea-2 hover:bg-suave-2/70">
                  {t.columnas.map((c) => (
                    <td key={c.clave} className={`px-2 py-2.5 ${c.tipo === 'texto' ? 'text-left' : 'text-right'}${colorDeColumna(nombre, c)}`}>{celda(f[c.clave] ?? null, c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            {t.totales && (
              <tfoot>
                <tr className="font-semibold">
                  {t.columnas.map((c, i) => (
                    <td key={c.clave} className={`px-2 py-2.5 ${c.tipo === 'texto' ? 'text-left' : 'text-right'}`}>{i === 0 && t.totales![c.clave] === undefined ? 'Total' : t.totales![c.clave] === undefined ? '' : celda(t.totales![c.clave] ?? null, c)}</td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {t && t.filas.length === 0 && !periodoInvalido && (
        <EstadoVacio icono="reportes" titulo="No hay datos en este período">
          Probá con otro rango de fechas. Solo cuentan los pedidos entregados.
        </EstadoVacio>
      )}
    </>
  );
}
