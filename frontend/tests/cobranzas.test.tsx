import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CuentaComercio, Deudor, Movimiento, Pago, ResumenCobranzas } from '../src/api/cobranzas';
import type { Pagina } from '../src/api/comun';
import { COMERCIOS } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_REPARTIDOR, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], limite = 15): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite });

const RESUMEN: ResumenCobranzas = { cobradoMes: '1200000.00', cobradoMesAnterior: '1000000.00', cobradoMesAnteriorAlDia: '1000000.00', diaDelMes: 5, aCobrar: '800000.00', vencido: '350000.00', comerciosConDeuda: 7, comerciosVencidos: 2, aFavor: '0.00', comerciosAFavor: 0 };
const DEUDORES: Deudor[] = [
  { id: 5, nombre: 'Kiosco Don Pepe', zona: 'Capital · Centro', saldo: '300000.00', vencido: '120000.50', limiteCredito: '1500000.00', ultimoPago: '2026-09-28T15:00:00.000Z', vencidaDesde: '2026-09-20', diasAtraso: 15 },
  { id: 6, nombre: 'Kiosco La Esquina', zona: null, saldo: '45000.00', vencido: '0.00', limiteCredito: null, ultimoPago: null, vencidaDesde: null, diasAtraso: 0 },
];
const CUENTA: CuentaComercio = {
  comercio: { id: 5, nombre: 'Kiosco Don Pepe' },
  saldo: '300000.00',
  vencido: '120000.50',
  limiteCredito: '1500000.00',
  creditoDisponible: '1200000.00',
  deudas: [
    { movimientoId: 1, pedidoId: 101, pedidoNumero: 1545, concepto: 'Pedido #1545', fechaVencimiento: '2026-09-20', importe: '200000.00', pendiente: '120000.50', vencida: true, diasAtraso: 15 },
    { movimientoId: 2, pedidoId: 102, pedidoNumero: 1550, concepto: 'Pedido #1550', fechaVencimiento: '2026-10-12', importe: '179999.50', pendiente: '179999.50', vencida: false, diasAtraso: 0 },
  ],
};
const MOVIMIENTOS: Movimiento[] = [
  { id: 3, fecha: '2026-10-03T15:00:00.000Z', tipo: 'credito', origen: 'pago', importe: '79999.50', concepto: 'Pago', fechaVencimiento: null, pedidoId: null, pedidoNumero: null, medio: 'transferencia', saldoResultante: '300000.00' },
  { id: 2, fecha: '2026-10-05T15:00:00.000Z', tipo: 'debito', origen: 'pedido', importe: '179999.50', concepto: 'Pedido #1550', fechaVencimiento: '2026-10-12', pedidoId: 102, pedidoNumero: 1550, medio: null, saldoResultante: '379999.50' },
];
const pago = (extra: Partial<Pago> = {}): Pago => ({ id: 9, fecha: '2026-10-03T15:00:00.000Z', comercio: { id: 5, nombre: 'Kiosco Don Pepe' }, monto: '79999.50', medio: 'transferencia', referencia: 'CBU 123', registradoPor: 'Martín Rojas', anulado: false, anuladoEn: null, motivoAnulacion: null, aplicado: '79999.50', ...extra });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /cobranzas/resumen': () => json(RESUMEN),
    'GET /cobranzas/deudores': () => json(pagina(DEUDORES)),
    'GET /cobranzas/comercios/5/cuenta': () => json(CUENTA),
    'GET /cobranzas/comercios/5/movimientos': () => json(pagina(MOVIMIENTOS, 10)),
    'GET /pagos': () => json(pagina([pago()], 10)),
    'GET /comercios': () => json({ datos: COMERCIOS, total: COMERCIOS.length, pagina: 1, limite: 20 }),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], metodo: string, ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta).at(-1);

describe('cobranzas de la distribuidora', () => {
  it('muestra los indicadores, la variación contra el mes anterior y los deudores', async () => {
    servidor();
    renderizar('/cobranzas');
    expect(await screen.findByText('Kiosco Don Pepe')).toBeInTheDocument();
    expect(screen.getByText('$1.200.000')).toBeInTheDocument();
    // La mejora se ve en verde, con flecha hacia arriba, y la aclaración al lado.
    expect(screen.getByText('▲ +20 %')).toHaveClass('text-exito');
    expect(screen.getByText('vs mes anterior al día 5')).toBeInTheDocument();
    expect(screen.getByText('7 comercios con deuda')).toBeInTheDocument();
    expect(screen.getByText('2 comercios con deuda vencida')).toBeInTheDocument();
    const fila = screen.getByText('Kiosco Don Pepe').closest('[role=row]') as HTMLElement;
    expect(within(fila).getByText('$300.000')).toBeInTheDocument();
    expect(within(fila).getByText('$120.001')).toBeInTheDocument(); // vencido (sin centavos, redondeado)
    expect(within(fila).getByText(/vencida hace 15 días/)).toBeInTheDocument();
    const otra = screen.getByText('Kiosco La Esquina').closest('[role=row]') as HTMLElement;
    expect(within(otra).getByText('Sin pagos')).toBeInTheDocument();
  });

  it('filtra por vencidos y por búsqueda', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/cobranzas');
    await screen.findByText('Kiosco Don Pepe');
    await user.click(screen.getByRole('tab', { name: 'Vencidos' }));
    await waitFor(() => expect(ultima(llamadas, 'GET', '/cobranzas/deudores')?.consulta).toMatchObject({ estado: 'vencidos' }));
    await user.type(screen.getByLabelText('Buscar comercio'), 'Pepe');
    await waitFor(() => expect(ultima(llamadas, 'GET', '/cobranzas/deudores')?.consulta).toMatchObject({ buscar: 'Pepe' }));
  });

  it('muestra el saldo a favor total y lista los comercios que pagaron de más', async () => {
    const user = userEvent.setup();
    const aFavor: Deudor = { id: 8, nombre: 'Kiosco El Sol', zona: null, saldo: '-4500.00', vencido: '0.00', limiteCredito: '0.00', ultimoPago: '2026-10-02T15:00:00.000Z', vencidaDesde: null, diasAtraso: 0 };
    const { llamadas } = servidor({
      'GET /cobranzas/resumen': () => json({ ...RESUMEN, aFavor: '4500.00', comerciosAFavor: 1 }),
      'GET /cobranzas/deudores': (_c, _h, consulta) => json(pagina(consulta.get('estado') === 'a_favor' ? [aFavor] : DEUDORES)),
    });
    renderizar('/cobranzas');
    expect(await screen.findByText('A favor de comercios')).toBeInTheDocument();
    expect(await screen.findByText('1 comercio pagó de más')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Saldo a favor' }));
    await waitFor(() => expect(ultima(llamadas, 'GET', '/cobranzas/deudores')?.consulta).toMatchObject({ estado: 'a_favor' }));
    const fila = (await screen.findByText('Kiosco El Sol')).closest('[role=row]') as HTMLElement;
    expect(within(fila).getByText('$4.500 a favor')).toBeInTheDocument();
  });

  it('en "Pagos recientes" se ven quiénes pagaron, cuánto, cómo y quién lo registró', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /pagos': () => json(pagina([pago(), pago({ id: 10, comercio: { id: 6, nombre: 'Kiosco La Esquina' }, monto: '5000.00', medio: 'efectivo', referencia: null, anulado: true })])) });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('tab', { name: 'Pagos recientes' }));
    const lista = await screen.findByRole('list', { name: 'Pagos recientes' });
    expect(await within(lista).findByText('Kiosco Don Pepe')).toBeInTheDocument();
    expect(within(lista).getByText(/Transferencia · CBU 123 · registró Martín Rojas/)).toBeInTheDocument();
    expect(within(lista).getByText('Anulado')).toBeInTheDocument();
    expect(ultima(llamadas, 'GET', '/pagos')?.consulta).toMatchObject({ pagina: '1' });
  });

  it('registra un pago desde la fila: el monto empieza vacío (la deuda es un atajo) y lleva una clave de idempotencia', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'POST /pagos': () => json({ pago: pago({ monto: '300000.00' }), cuenta: { ...CUENTA, saldo: '0.00', vencido: '0.00', deudas: [] } }, 201),
    });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago de Kiosco Don Pepe' }));
    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getByLabelText('Monto cobrado')).toHaveValue('');
    // El atajo completa la deuda solo si se lo pide.
    await user.click(within(dialogo).getByRole('button', { name: 'Cobrar toda la deuda ($300.000,00)' }));
    expect(within(dialogo).getByLabelText('Monto cobrado')).toHaveValue('300000');
    await user.clear(within(dialogo).getByLabelText('Monto cobrado'));
    await user.type(within(dialogo).getByLabelText('Monto cobrado'), '15.000,50');
    await user.selectOptions(within(dialogo).getByLabelText('Medio de pago'), 'transferencia');
    await user.type(within(dialogo).getByLabelText('Referencia (opcional)'), 'Transf 4411');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar pago' }));

    expect(await screen.findByText(/Pago de \$300\.000,00 de Kiosco Don Pepe registrado/)).toBeInTheDocument();
    const cuerpo = ultima(llamadas, 'POST', '/pagos')?.cuerpo as Record<string, unknown>;
    expect(cuerpo).toMatchObject({ comercioId: 5, monto: '15000.50', medio: 'transferencia', referencia: 'Transf 4411' });
    expect(cuerpo.claveIdempotencia).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('el aviso de «pago registrado» trae el botón «Anular pago»: pide el motivo y anula ese pago', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'POST /pagos': () => json({ pago: pago({ id: 77, monto: '300000.00' }), cuenta: { ...CUENTA, saldo: '0.00', vencido: '0.00', deudas: [] } }, 201),
      'POST /pagos/77/anular': () => json(pago({ id: 77, anulado: true, motivoAnulacion: 'Monto equivocado' })),
    });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago de Kiosco Don Pepe' }));
    await user.type(within(await screen.findByRole('dialog')).getByLabelText('Monto cobrado'), '300000');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Registrar pago' }));
    const aviso = (await screen.findByText(/Pago de \$300\.000,00 de Kiosco Don Pepe registrado/)).closest('[role=status]') as HTMLElement;
    await user.click(within(aviso).getByRole('button', { name: 'Anular el pago recién registrado' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Anular el pago?' });
    expect(within(dialogo).getByRole('button', { name: 'Sí, anular pago' })).toBeDisabled();
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Monto equivocado');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, anular pago' }));
    expect(await screen.findByText(/Pago anulado\. La deuda que cubría volvió a quedar pendiente/)).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pagos/77/anular')?.cuerpo).toEqual({ motivo: 'Monto equivocado' });
  });

  it('en «Pagos recientes» cada pago vigente tiene su botón «Anular»: pide confirmación con motivo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /pagos': () => json(pagina([pago({ id: 9 }), pago({ id: 10, anulado: true, motivoAnulacion: 'x', monto: '5000.00' })], 15)),
      'POST /pagos/9/anular': () => json(pago({ anulado: true })),
    });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('tab', { name: 'Pagos recientes' }));
    const lista = await screen.findByRole('list', { name: 'Pagos recientes' });
    expect(within(lista).getAllByRole('button', { name: /^Anular el pago/ })).toHaveLength(1); // el anulado no tiene
    await user.click(within(lista).getByRole('button', { name: 'Anular el pago de $79.999,50 de Kiosco Don Pepe' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Anular el pago?' });
    expect(within(dialogo).getByRole('button', { name: 'Sí, anular pago' })).toBeDisabled();
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Se cobró dos veces');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, anular pago' }));
    expect(await screen.findByText(/Pago anulado/)).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pagos/9/anular')?.cuerpo).toEqual({ motivo: 'Se cobró dos veces' });
  });

  it('el vendedor no ve «Anular» en los pagos recientes', async () => {
    const user = userEvent.setup();
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('tab', { name: 'Pagos recientes' }));
    await screen.findByRole('list', { name: 'Pagos recientes' });
    expect(screen.queryByRole('button', { name: /^Anular el pago/ })).not.toBeInTheDocument();
  });

  it('quien puede cobrar pero no anular (el vendedor) no ve el botón «Anular pago» en el aviso', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /pagos': () => json({ pago: pago({ id: 78, monto: '300000.00' }), cuenta: { ...CUENTA, saldo: '0.00', vencido: '0.00', deudas: [] } }, 201) }, PERFIL_VENDEDOR);
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago de Kiosco Don Pepe' }));
    await user.type(within(await screen.findByRole('dialog')).getByLabelText('Monto cobrado'), '300000');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Registrar pago' }));
    await screen.findByText(/Pago de \$300\.000,00 de Kiosco Don Pepe registrado/);
    expect(screen.queryByRole('button', { name: 'Anular el pago recién registrado' })).not.toBeInTheDocument();
  });

  it('valida el importe y no envía nada si es inválido', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago de Kiosco La Esquina' }));
    const dialogo = await screen.findByRole('dialog');
    await user.clear(within(dialogo).getByLabelText('Monto cobrado'));
    await user.type(within(dialogo).getByLabelText('Monto cobrado'), 'abc');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar pago' }));
    expect(await within(dialogo).findByText(/Ingresá un importe válido/)).toBeInTheDocument();
    await user.clear(within(dialogo).getByLabelText('Monto cobrado'));
    await user.type(within(dialogo).getByLabelText('Monto cobrado'), '0');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar pago' }));
    expect(await within(dialogo).findByText('El importe tiene que ser mayor a cero')).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pagos')).toBeUndefined();
  });

  it('desde el botón general se elige el comercio; sin elegir no se envía', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /pagos': () => json({ pago: pago(), cuenta: CUENTA }, 201) });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago' }));
    const dialogo = await screen.findByRole('dialog');
    await user.type(within(dialogo).getByLabelText('Monto cobrado'), '1000');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar pago' }));
    expect(await within(dialogo).findByText('Elegí el comercio que pagó')).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pagos')).toBeUndefined();
    expect(within(dialogo).queryByLabelText('Buscar comercio')).not.toBeInTheDocument(); // un solo campo, sin buscador aparte
    await user.click(within(dialogo).getByRole('combobox', { name: 'Comercio' }));
    const opciones = await within(dialogo).findAllByRole('option');
    await user.click(within(opciones[0]!).getByRole('button'));
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/pagos')?.cuerpo).toMatchObject({ comercioId: COMERCIOS[0]!.id, monto: '1000.00' }));
  });

  it('muestra el error del servidor dentro del diálogo', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /pagos': () => errorApi(404, 'NO_ENCONTRADO', 'No encontramos el comercio.') });
    renderizar('/cobranzas');
    await user.click(await screen.findByRole('button', { name: 'Registrar pago de Kiosco Don Pepe' }));
    await user.type(within(await screen.findByRole('dialog')).getByLabelText('Monto cobrado'), '1000');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText('No encontramos el comercio.')).toBeInTheDocument();
  });

  it('el repartidor puede registrar un cobro y ve los suyos (hoy y de días anteriores), pero no saldos ni deudores', async () => {
    const hoy = new Date().toISOString();
    const { llamadas } = servidor(
      {
        'GET /pagos/mios': () =>
          json({
            ...pagina([pago({ id: 31, fecha: hoy, monto: '15000.00', medio: 'efectivo', referencia: null }), pago({ id: 30, fecha: hoy, comercio: { id: 6, nombre: 'Kiosco La Esquina' }, monto: '5000.00', anulado: true }), pago({ id: 20, fecha: '2026-09-02T15:00:00.000Z', monto: '8000.00' })]),
            cobradoHoy: '15000.00',
            cantidadHoy: 1,
          }),
      },
      PERFIL_REPARTIDOR,
    );
    renderizar('/cobranzas');
    expect(await screen.findByRole('button', { name: 'Registrar pago' })).toBeInTheDocument();
    expect(await screen.findByText('Cobrado hoy')).toBeInTheDocument();
    expect(screen.getByText('Cobrado hoy').nextSibling).toHaveTextContent('$15.000');
    const lista = await screen.findByRole('list', { name: 'Cobros que registré' });
    expect(within(lista).getByText('Hoy')).toBeInTheDocument();
    expect(within(lista).getByText('02/09/2026')).toBeInTheDocument(); // y los de días anteriores
    expect(within(lista).getByText('Kiosco La Esquina')).toBeInTheDocument();
    expect(within(lista).getByText('Anulado')).toBeInTheDocument();
    expect(within(lista).getAllByText('Kiosco Don Pepe')).toHaveLength(2);
    expect(within(lista).queryByRole('link')).not.toBeInTheDocument(); // no puede abrir la cuenta del comercio
    expect(screen.queryByText('Registrá los cobros que hacés en la entrega')).not.toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta.startsWith('/cobranzas/'))).toBe(false);
  });

  it('si el repartidor todavía no cobró nada, lo explica', async () => {
    servidor({ 'GET /pagos/mios': () => json({ ...pagina([]), cobradoHoy: '0.00', cantidadHoy: 0 }) }, PERFIL_REPARTIDOR);
    renderizar('/cobranzas');
    expect(await screen.findByText('Todavía no registraste cobros')).toBeInTheDocument();
  });

  it('el vendedor ve las cobranzas y puede registrar un cobro', async () => {
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/cobranzas');
    expect(await screen.findByText('Kiosco Don Pepe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar pago de Kiosco Don Pepe' })).toBeInTheDocument();
  });
});

describe('cuenta corriente de un comercio', () => {
  it('muestra saldo, vencido, deudas, movimientos con saldo acumulado y pagos', async () => {
    servidor();
    renderizar('/cobranzas/5');
    expect(await screen.findByRole('heading', { name: 'Kiosco Don Pepe' })).toBeInTheDocument();
    expect(screen.getByText('Saldo (lo que debe)').nextSibling).toHaveTextContent('$300.000');
    expect(screen.getByText('Deuda vencida').nextSibling).toHaveTextContent('$120.000,50');
    expect(screen.getByText('Disponible: $1.200.000')).toBeInTheDocument();
    const deudas = screen.getByRole('region', { name: 'Deudas pendientes' });
    expect(within(deudas).getByRole('link', { name: 'Pedido #1545' })).toHaveAttribute('href', '/pedidos/101');
    expect(within(deudas).getByText('Vencida hace 15 días')).toBeInTheDocument();
    expect(within(deudas).getByText(/de \$200\.000/)).toBeInTheDocument(); // pago parcial
    const movs = screen.getByRole('region', { name: 'Movimientos' });
    expect(within(movs).getByText('−$79.999,50')).toBeInTheDocument();
    expect(within(movs).getByRole('link', { name: 'Pedido #1550' })).toHaveAttribute('href', '/pedidos/102'); // el movimiento de un pedido lleva al pedido
    expect(within(movs).getByText('Saldo $379.999,50')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Pagos' })).getByText(/CBU 123/)).toBeInTheDocument();
  });

  it('el saldo a favor se muestra como tal', async () => {
    servidor({ 'GET /cobranzas/comercios/5/cuenta': () => json({ ...CUENTA, saldo: '-2000.00', vencido: '0.00', deudas: [] }) });
    renderizar('/cobranzas/5');
    expect(await screen.findByText('Saldo a favor')).toBeInTheDocument();
    expect(screen.getByText('Saldo a favor').nextSibling).toHaveTextContent('$2.000');
    expect(screen.getByText('No hay deudas pendientes.')).toBeInTheDocument();
  });

  it('el administrador anula un pago con motivo; la acción exige el motivo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /pagos/9/anular': () => json(pago({ anulado: true, motivoAnulacion: 'Se cargó mal' })) });
    renderizar('/cobranzas/5');
    await user.click(await screen.findByRole('button', { name: 'Anular el pago de $79.999,50' }));
    const dialogo = await screen.findByRole('dialog');
    const confirmar = within(dialogo).getByRole('button', { name: 'Sí, anular pago' });
    expect(confirmar).toBeDisabled();
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Se cargó mal');
    await user.click(confirmar);
    expect(await screen.findByText(/Pago anulado/)).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pagos/9/anular')?.cuerpo).toEqual({ motivo: 'Se cargó mal' });
  });

  it('un pago anulado se ve tachado con su motivo y no se puede anular de nuevo', async () => {
    servidor({ 'GET /pagos': () => json(pagina([pago({ anulado: true, motivoAnulacion: 'Cheque rechazado' })], 10)) });
    renderizar('/cobranzas/5');
    expect(await screen.findByText('Anulado: Cheque rechazado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Anular el pago/ })).not.toBeInTheDocument();
  });

  it('el vendedor ve la cuenta y puede cobrar, pero no anular pagos', async () => {
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/cobranzas/5');
    expect(await screen.findByRole('heading', { name: 'Kiosco Don Pepe' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Registrar pago/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Anular/ })).not.toBeInTheDocument();
  });

  it('un comercio inexistente muestra el aviso', async () => {
    servidor({ 'GET /cobranzas/comercios/5/cuenta': () => errorApi(404, 'NO_ENCONTRADO', 'No existe') });
    renderizar('/cobranzas/5');
    expect(await screen.findByRole('heading', { name: 'No encontramos ese comercio' })).toBeInTheDocument();
  });
});

describe('mi cuenta (comercio)', () => {
  it('muestra la cuenta propia, avisa la deuda vencida y no ofrece cobrar ni anular', async () => {
    const { llamadas } = servidor(
      {
        'GET /mi-cuenta': () => json(CUENTA),
        'GET /mi-cuenta/movimientos': () => json(pagina(MOVIMIENTOS, 10)),
        'GET /mi-cuenta/pagos': () => json(pagina([pago()], 10)),
        'GET /mi-comercio': () => json({ id: 5, nombre: 'Kiosco Don Pepe', zona: null, cuenta: { saldo: '300000.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, excedido: false } }),
      },
      PERFIL_COMERCIO,
    );
    renderizar('/cuenta');
    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeInTheDocument();
    expect(await screen.findByText(/Tenés deuda vencida/)).toBeInTheDocument();
    expect(screen.getByText('Saldo (lo que debe)').nextSibling).toHaveTextContent('$300.000');
    expect(screen.queryByRole('button', { name: /Registrar pago|Anular/ })).not.toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta.startsWith('/cobranzas'))).toBe(false);
  });
});
