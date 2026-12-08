import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ResumenVentas, Tabla } from '../src/api/reportes';
import { pedidoResumen } from './datos-pedidos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_REPARTIDOR, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const anio = new Date().getFullYear();
const RESUMEN: ResumenVentas = {
  mes: { desde: `${anio}-10-01`, hasta: `${anio}-11-01` },
  ventasMes: '1200000.00',
  ventasMesAnterior: '1000000.00',
  diaDelMes: 5,
  variacionPct: 20,
  pedidosMes: 24,
  ticketPromedio: '50000.00',
  ventasPorMes: Array.from({ length: 12 }, (_, i) => ({ mes: `${anio}-${String(i + 1).padStart(2, '0')}`, total: String((i + 1) * 100000) + '.00' })),
  porZona: [{ zona: 'Capital · Centro', total: '700000.00', porcentaje: 58.3 }, { zona: 'Rivadavia', total: '500000.00', porcentaje: 41.7 }],
  topProductos: [{ nombre: 'Yerba mate Playadito 1 kg', unidades: 120, importe: '145000.00' }],
  pedidosPorConfirmar: { pendiente: 3, revisar: 1 },
};
const TABLA_VENTAS: Tabla = {
  nombre: 'ventas',
  titulo: 'Ventas por día',
  desde: `${anio}-10-01`,
  hasta: `${anio}-10-05`,
  columnas: [{ clave: 'periodo', titulo: 'Fecha', tipo: 'texto' }, { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero' }, { clave: 'total', titulo: 'Ventas', tipo: 'moneda' }, { clave: 'porcentaje', titulo: '% del total', tipo: 'porcentaje' }],
  filas: [{ periodo: `${anio}-10-01`, pedidos: 4, total: '200000.00', porcentaje: 40.5 }, { periodo: `${anio}-10-02`, pedidos: 6, total: '300000.00', porcentaje: 59.5 }],
  totales: { pedidos: 10, total: '500000.00' },
};

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /reportes/resumen': () => json(RESUMEN),
    'GET /cobranzas/resumen': () => json({ cobradoMes: '900000.00', cobradoMesAnterior: '800000.00', cobradoMesAnteriorAlDia: '800000.00', diaDelMes: 5, aCobrar: '400000.00', vencido: '150000.00', comerciosConDeuda: 7, comerciosVencidos: 2 }),
    'GET /pedidos': () => json({ datos: [pedidoResumen({ id: 8, numero: 1601, estado: 'pendiente' }), pedidoResumen({ id: 9, numero: 1602, estado: 'revisar', total: '12500.00' })], total: 2, pagina: 1, limite: 5 }),
    'GET /reportes/ventas': () => json(TABLA_VENTAS),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1);

describe('resumen de la distribuidora (Inicio)', () => {
  it('muestra ventas con su variación, cobranzas, gráfico por mes, zonas, pedidos por confirmar y más vendidos', async () => {
    servidor();
    renderizar('/');
    expect(await screen.findByText('$1.200.000')).toBeInTheDocument();
    expect(screen.getByText('▲ +20 %')).toHaveClass('text-exito');
    expect(screen.getByText('vs mes anterior al día 5')).toBeInTheDocument();
    expect(screen.getByText('Cobrado este mes').nextSibling).toHaveTextContent('$900.000');
    expect(screen.getByText('A cobrar (en plazo)').nextSibling).toHaveTextContent('$400.000');
    expect(screen.getByText('Vencido').nextSibling).toHaveTextContent('$150.000');
    expect(screen.getByText('2 comercios')).toBeInTheDocument();

    const grafico = screen.getByRole('list', { name: 'Ventas por mes' });
    expect(within(grafico).getAllByRole('listitem')).toHaveLength(12);
    expect(within(grafico).getByRole('button', { name: 'Oct: $1.000.000' })).toBeInTheDocument(); // texto accesible de cada barra

    const zonas = screen.getByRole('region', { name: 'Ventas por zona' });
    expect(within(zonas).getByText(/58,3 %/)).toBeInTheDocument();
    const pendientes = screen.getByRole('region', { name: 'Pedidos por confirmar' });
    expect(within(pendientes).getAllByRole('link', { name: 'Kiosco Don Pepe' })).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'Productos más vendidos' })).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
  });

  it('al tocar un mes del gráfico, muestra el resumen de ese mes con ventas, ticket, variación y lo más vendido', async () => {
    const user = userEvent.setup();
    const mesActual = Number(RESUMEN.mes.desde.slice(5, 7)); // el mes «actual» de los datos de prueba, no el del reloj
    const mes = Math.max(2, mesActual - 1); // un mes que ya pasó (y con uno anterior para comparar)
    const etiqueta = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][mes - 1]!;
    const { llamadas } = servidor({
      'GET /reportes/ventas': () => json({ ...TABLA_VENTAS, columnas: [], filas: [{ periodo: `${anio}-${String(mes).padStart(2, '0')}-01`, pedidos: 31, total: String(mes * 100000), ticket: '12345.00' }], totales: null }),
      'GET /reportes/productos': () => json({ ...TABLA_VENTAS, nombre: 'productos', filas: [{ nombre: 'Yerba mate Playadito 1 kg', unidades: 77, importe: '90000.00' }] }),
      'GET /reportes/zonas': () => json({ ...TABLA_VENTAS, nombre: 'zonas', filas: [{ zona: 'Rivadavia', total: '120000.00', porcentaje: 60 }] }),
      'GET /reportes/comercios': () => json({ ...TABLA_VENTAS, nombre: 'comercios', filas: [{ nombre: 'Kiosco La Esquina', total: '45000.00' }] }),
    });
    renderizar('/');
    const grafico = await screen.findByRole('list', { name: 'Ventas por mes' });
    expect(screen.getByText('Tocá un mes para ver su resumen')).toBeInTheDocument();
    await user.click(within(grafico).getByRole('button', { name: new RegExp(`^${etiqueta}:`) }));

    const detalle = await screen.findByRole('region', { name: /^Resumen de / });
    expect(within(detalle).getByText(new RegExp(`de ${anio}`))).toBeInTheDocument();
    expect(await within(detalle).findByText('31')).toBeInTheDocument(); // pedidos entregados
    expect(within(detalle).getByText('$12.345')).toBeInTheDocument(); // ticket promedio
    expect(within(detalle).getByText('▲ +' + String(Math.round(((mes * 100000 - (mes - 1) * 100000) / ((mes - 1) * 100000)) * 1000) / 10).replace('.', ',') + ' %')).toBeInTheDocument();
    expect(await within(detalle).findByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(within(detalle).getByText('Rivadavia')).toBeInTheDocument();
    expect(within(detalle).getByText('Kiosco La Esquina')).toBeInTheDocument();
    // Pide el reporte de ESE mes (del 1 al último día).
    const pedido = ultima(llamadas, '/reportes/productos');
    expect(pedido?.consulta).toMatchObject({ desde: `${anio}-${String(mes).padStart(2, '0')}-01`, limite: '5' });

    // Volver a tocar el mismo mes (o "Quitar selección") lo suelta.
    await user.click(within(grafico).getByRole('button', { name: new RegExp(`^${etiqueta}:`) }));
    expect(screen.queryByRole('region', { name: /^Resumen de / })).not.toBeInTheDocument();
  });

  it('los meses que todavía no llegaron no se pueden elegir', async () => {
    servidor();
    renderizar('/');
    const grafico = await screen.findByRole('list', { name: 'Ventas por mes' });
    // El mes «actual» es el del resumen de ejemplo (octubre), no el del día en que se corre la prueba.
    const mesActual = Number(RESUMEN.mes.desde.slice(5, 7));
    const botones = within(grafico).getAllByRole('button');
    botones.forEach((b, i) => (i + 1 > mesActual ? expect(b).toBeDisabled() : expect(b).toBeEnabled()));
  });

  it('una variación negativa se marca como baja y sin mes anterior no se inventa un porcentaje', async () => {
    servidor({ 'GET /reportes/resumen': () => json({ ...RESUMEN, variacionPct: -12.5 }) });
    renderizar('/');
    // Una baja se ve en rojo y con flecha hacia abajo.
    expect(await screen.findByText('▼ -12,5 %')).toHaveClass('text-error');
    expect(screen.getByText('vs mes anterior al día 5')).toBeInTheDocument();
  });

  it('sin variación (mes anterior sin ventas) muestra la cantidad de pedidos', async () => {
    servidor({ 'GET /reportes/resumen': () => json({ ...RESUMEN, variacionPct: null }) });
    renderizar('/');
    expect(await screen.findByText('24 pedidos entregados')).toBeInTheDocument();
  });

  it('el repartidor no ve el resumen de ventas ni lo pide al servidor', async () => {
    const { llamadas } = servidor({}, PERFIL_REPARTIDOR);
    renderizar('/');
    expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta.startsWith('/reportes'))).toBe(false);
  });

  it('un error del servidor se informa', async () => {
    servidor({ 'GET /reportes/resumen': () => json({ error: { codigo: 'X', mensaje: 'falló' } }, 500) });
    renderizar('/');
    expect(await screen.findByText(/No se pudo cargar el resumen/)).toBeInTheDocument();
  });
});

describe('pantalla de reportes', () => {
  it('las etiquetas del gráfico llevan primero el día y después el mes (01/10, no 10/01)', async () => {
    servidor();
    renderizar('/reportes');
    const grafico = await screen.findByRole('list', { name: 'Ventas del período' });
    expect(within(grafico).getByText('01/10')).toBeInTheDocument();
    expect(within(grafico).getByText('02/10')).toBeInTheDocument();
    expect(within(grafico).queryByText('10/01')).not.toBeInTheDocument();
  });

  it('muestra la tabla con totales y el período de este mes por defecto', async () => {
    const { llamadas } = servidor();
    renderizar('/reportes');
    const tabla = await screen.findByRole('table', { name: 'Ventas por día' });
    expect(within(tabla).getByText('$200.000')).toBeInTheDocument();
    expect(within(tabla).getAllByText(`01/10/${anio}`).length).toBeGreaterThan(0); // fechas dd/mm/aaaa
    expect(within(tabla).getByText('40,5 %')).toBeInTheDocument();
    expect(within(tabla).getByText('Total')).toBeInTheDocument();
    expect(within(tabla).getByText('$500.000')).toBeInTheDocument();
    const consulta = ultima(llamadas, '/reportes/ventas')!.consulta;
    expect(consulta.desde).toMatch(/^\d{4}-\d{2}-01$/);
    expect(consulta.agrupar).toBe('dia');
    expect(screen.getByRole('list', { name: 'Ventas del período' })).toBeInTheDocument();
  });

  it('cambia de reporte, de período y de agrupación pidiéndolo al servidor', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /reportes/productos': () => json({ ...TABLA_VENTAS, nombre: 'productos', titulo: 'Productos más vendidos', columnas: [{ clave: 'nombre', titulo: 'Producto', tipo: 'texto' }], filas: [{ nombre: 'Yerba' }], totales: null }),
    });
    renderizar('/reportes');
    await screen.findByRole('table', { name: 'Ventas por día' });
    await user.selectOptions(screen.getByLabelText('Agrupar por'), 'mes');
    await waitFor(() => expect(ultima(llamadas, '/reportes/ventas')?.consulta.agrupar).toBe('mes'));
    await user.click(screen.getByRole('button', { name: 'Últimos 90 días' }));
    await waitFor(() => expect(ultima(llamadas, '/reportes/ventas')?.consulta.desde).not.toMatch(/-01$/));
    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    expect(await screen.findByRole('table', { name: 'Productos más vendidos' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Agrupar por')).not.toBeInTheDocument(); // solo aplica a ventas
  });

  it('un período invertido se avisa y no se puede exportar', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/reportes');
    await screen.findByRole('table', { name: 'Ventas por día' });
    const hasta = screen.getByLabelText('Hasta');
    await user.clear(hasta);
    await user.type(hasta, '2020-01-01');
    expect(await screen.findByText(/no puede ser posterior/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar a Excel (CSV)' })).toBeDisabled();
  });

  it('exporta a CSV con la sesión actual', async () => {
    const user = userEvent.setup();
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = () => 'blob:csv';
    const { llamadas } = servidor({ 'GET /reportes/ventas': (_c, _h, q) => (q.get('formato') === 'csv' ? new Response('a;b', { headers: { 'Content-Type': 'text/csv' } }) : json(TABLA_VENTAS)) });
    renderizar('/reportes');
    await screen.findByRole('table', { name: 'Ventas por día' });
    await user.click(screen.getByRole('button', { name: 'Exportar a Excel (CSV)' }));
    await waitFor(() => expect(clic).toHaveBeenCalled());
    const pedido = llamadas.filter((l) => l.ruta === '/reportes/ventas' && l.consulta.formato === 'csv').at(-1)!;
    expect(pedido.autorizacion).toBe('Bearer token-1');
    clic.mockRestore();
  });

  it('sin datos en el período lo explica', async () => {
    servidor({ 'GET /reportes/ventas': () => json({ ...TABLA_VENTAS, filas: [], totales: null }) });
    renderizar('/reportes');
    expect(await screen.findByText('No hay datos en este período')).toBeInTheDocument();
  });

  it('el vendedor entra a los reportes; el repartidor no', async () => {
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/reportes');
    expect(await screen.findByRole('table', { name: 'Ventas por día' })).toBeInTheDocument();
  });
  it('el repartidor no tiene acceso a la sección', async () => {
    servidor({}, PERFIL_REPARTIDOR);
    renderizar('/reportes');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });
});
