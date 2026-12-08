import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Pagina } from '../src/api/comun';
import type { EstadoFacturacion, Factura, PedidoPendiente } from '../src/api/facturas';
import { pedidoDetalle } from './datos-pedidos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], limite = 12): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite });

const CONFIG_COMPLETA = { razonSocial: 'Distribuidora Marquez S.R.L.', nombre: 'Distribuidora Marquez', cuit: '30-71234567-1', condicionIva: 'responsable_inscripto' as const, domicilio: 'Av. Siempre Viva 123', inicioActividades: null, puntoVenta: 3, ambienteArca: 'homologacion' as const };
const ESTADO_SIMULADO: EstadoFacturacion = { delegacion: { modo: 'simulado', proveedor: null, verificadaEn: null }, configuracion: CONFIG_COMPLETA, faltantes: [], arca: { modo: 'simulado', ambiente: 'simulado', servidores: null, error: null } };
const PENDIENTES: PedidoPendiente[] = [
  { pedidoId: 7, numero: 1600, comercio: { id: 5, nombre: 'Kiosco Don Pepe', condicionIva: 'responsable_inscripto' }, tipoPrevisto: 'A', total: '92000.00', entregadoEn: '2026-10-05T15:00:00.000Z', errorDetalle: null },
  { pedidoId: 8, numero: 1601, comercio: { id: 6, nombre: 'Kiosco La Esquina', condicionIva: 'consumidor_final' }, tipoPrevisto: 'B', total: '12500.00', entregadoEn: '2026-10-04T15:00:00.000Z', errorDetalle: '10015: DocNro invalido' },
];
const factura = (extra: Partial<Factura> = {}): Factura => ({ id: 1, pedidoId: 7, pedidoNumero: 1600, comercio: { id: 5, nombre: 'Kiosco Don Pepe' }, tipo: 'A', ambiente: 'simulado', puntoVenta: 3, numero: 12, numeroCompleto: '0003-00000012', fechaEmision: '2026-10-05', cae: '70123456789012', caeVencimiento: '2026-10-15', importeNeto: '76033.06', importeIva: '15966.94', importeTotal: '92000.00', estado: 'emitida', errorDetalle: null, creadoEn: '2026-10-05T15:30:00.000Z', esNotaCredito: false, facturaAsociada: null, notaCredito: null, anuladaEn: null, motivoAnulacion: null, ...extra });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /facturacion/estado': () => json(ESTADO_SIMULADO),
    'GET /facturacion/pendientes': () => json(pagina(PENDIENTES)),
    'GET /facturas': () => json(pagina([factura()])),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], metodo: string, ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta).at(-1);

describe('facturación de la distribuidora', () => {
  it('cada pedido por facturar muestra qué tipo de factura se va a emitir y por qué', async () => {
    servidor();
    renderizar('/facturacion');
    const lista = await screen.findByRole('list', { name: 'Pedidos por facturar' });
    const primero = (await within(lista).findByText(/Pedido #1600/)).closest('li') as HTMLElement;
    expect(within(primero).getByText('Factura A')).toBeInTheDocument();
    expect(within(primero).getByText('Responsable Inscripto')).toBeInTheDocument();
    const segundo = within(lista).getByText(/Pedido #1601/).closest('li') as HTMLElement;
    expect(within(segundo).getByText('Factura B')).toBeInTheDocument();
    expect(screen.getByText(/El tipo de factura no se elige: se define solo/)).toBeInTheDocument();
  });

  it('muestra el estado de ARCA y los pedidos por facturar, con el error del último intento', async () => {
    servidor();
    renderizar('/facturacion');
    expect(await screen.findByText('ARCA simulado')).toBeInTheDocument();
    expect(screen.getByText(/no tienen validez fiscal/)).toBeInTheDocument();
    const lista = screen.getByRole('list', { name: 'Pedidos por facturar' });
    expect(within(lista).getByText('Pedido #1600 · Kiosco Don Pepe')).toBeInTheDocument();
    expect(within(lista).getByText(/Último intento fallido: 10015: DocNro invalido/)).toBeInTheDocument();
    expect(within(lista).getByRole('button', { name: 'Emitir factura del pedido #1600' })).toHaveTextContent('Emitir factura');
    expect(within(lista).getByRole('button', { name: 'Emitir factura del pedido #1601' })).toHaveTextContent('Reintentar');
  });

  it('emite la factura y lo avisa con su número', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /pedidos/7/facturar': () => json(factura(), 201) });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('button', { name: 'Emitir factura del pedido #1600' }));
    expect(await screen.findByText('Factura A 0003-00000012 emitida.')).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/pedidos/7/facturar')).toBeDefined();
  });

  it('el aviso de factura emitida trae a la derecha el botón «Ver PDF»', async () => {
    const user = userEvent.setup();
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    URL.createObjectURL = () => 'blob:pdf-nueva';
    servidor({ 'POST /pedidos/7/facturar': () => json(factura(), 201), 'GET /facturas/1/pdf': () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } }) });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('button', { name: 'Emitir factura del pedido #1600' }));
    const aviso = (await screen.findByText('Factura A 0003-00000012 emitida.')).closest('[role=status]') as HTMLElement;
    await user.click(within(aviso).getByRole('button', { name: 'Ver el PDF de la factura 0003-00000012' }));
    await waitFor(() => expect(abrir).toHaveBeenCalledWith('blob:pdf-nueva', '_blank', 'noopener'));
  });

  it('anula una factura emitida pidiendo el motivo: avisa con la nota de crédito (y su PDF) y el pedido vuelve a «Por facturar»', async () => {
    const user = userEvent.setup();
    const anulada = factura({ estado: 'anulada', anuladaEn: '2026-10-12T15:00:00.000Z', motivoAnulacion: 'CUIT mal cargado', notaCredito: { id: 2, numeroCompleto: '0003-00000003', fechaEmision: '2026-10-12' } });
    const { llamadas } = servidor({ 'POST /facturas/1/anular': () => json(anulada) });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('tab', { name: 'Emitidas' }));
    const lista = await screen.findByRole('list', { name: 'Facturas emitidas' });
    await user.click(within(lista).getByRole('button', { name: 'Anular la factura 0003-00000012' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Anular la factura?' });
    expect(within(dialogo).getByText(/se emite una/)).toHaveTextContent('nota de crédito A');
    expect(within(dialogo).getByText(/La deuda del comercio no cambia/)).toBeInTheDocument();
    // Sin motivo no se puede confirmar.
    expect(within(dialogo).getByRole('button', { name: 'Sí, anular factura' })).toBeDisabled();
    await user.type(within(dialogo).getByLabelText('Motivo'), 'CUIT mal cargado');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, anular factura' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/facturas/1/anular')?.cuerpo).toEqual({ motivo: 'CUIT mal cargado' }));
    const aviso = (await screen.findByText(/Factura A 0003-00000012 anulada con la nota de crédito 0003-00000003/)).closest('[role=status]') as HTMLElement;
    expect(within(aviso).getByRole('button', { name: 'Ver el PDF de la nota de crédito 0003-00000003' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '¿Anular la factura?' })).not.toBeInTheDocument();
  });

  it('muestra el error si ARCA rechaza la nota de crédito, sin cerrar el cuadro', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /facturas/1/anular': () => errorApi(422, 'ARCA_RECHAZO', 'ARCA rechazó la nota de crédito: 10016: comprobante asociado invalido') });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('tab', { name: 'Emitidas' }));
    await user.click(await screen.findByRole('button', { name: 'Anular la factura 0003-00000012' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Anular la factura?' });
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Error de carga');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, anular factura' }));
    expect(await within(dialogo).findByText(/ARCA rechazó la nota de crédito/)).toBeInTheDocument();
  });

  it('las facturas anuladas tienen su pestaña, con la nota de crédito y el motivo, y no se pueden anular de nuevo', async () => {
    const user = userEvent.setup();
    const anulada = factura({ estado: 'anulada', anuladaEn: '2026-10-12T15:00:00.000Z', motivoAnulacion: 'CUIT mal cargado', notaCredito: { id: 2, numeroCompleto: '0003-00000003', fechaEmision: '2026-10-12' } });
    const { llamadas } = servidor({ 'GET /facturas': (_c, _h, consulta) => json(pagina(consulta.get('estado') === 'anulada' ? [anulada] : [])) });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('tab', { name: 'Anuladas' }));
    const lista = await screen.findByRole('list', { name: 'Facturas anuladas' });
    expect(within(lista).getByText(/nota de crédito A 0003-00000003 · CUIT mal cargado/)).toBeInTheDocument();
    expect(within(lista).getByRole('button', { name: 'Ver el PDF de la factura 0003-00000012' })).toBeInTheDocument();
    expect(within(lista).getByRole('button', { name: 'Ver el PDF de la nota de crédito 0003-00000003' })).toBeInTheDocument();
    expect(within(lista).queryByRole('button', { name: /Anular la factura/ })).not.toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/facturas' && l.consulta?.estado === 'anulada')).toBe(true);
  });

  it('muestra el rechazo de ARCA como error', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /pedidos/7/facturar': () => errorApi(422, 'ARCA_RECHAZO', 'ARCA rechazó el comprobante: 10015: DocNro invalido') });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('button', { name: 'Emitir factura del pedido #1600' }));
    expect(await screen.findByText(/ARCA rechazó el comprobante/)).toBeInTheDocument();
  });

  it('si faltan datos del emisor lo avisa y no deja emitir', async () => {
    servidor({ 'GET /facturacion/estado': () => json({ ...ESTADO_SIMULADO, faltantes: ['CUIT', 'punto de venta'] }) });
    renderizar('/facturacion');
    expect(await screen.findByText(/falta completar: CUIT, punto de venta/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Emitir factura del pedido #1600' })).toBeDisabled();
  });

  it('lista las facturas emitidas y abre el PDF', async () => {
    const user = userEvent.setup();
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    URL.createObjectURL = () => 'blob:pdf';
    const { llamadas } = servidor({ 'GET /facturas/1/pdf': () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } }) });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('tab', { name: 'Emitidas' }));
    const lista = await screen.findByRole('list', { name: 'Facturas emitidas' });
    expect(within(lista).getByText('Factura A 0003-00000012')).toBeInTheDocument();
    expect(within(lista).getByText('Simulada')).toBeInTheDocument(); // no es real: se marca
    await user.click(within(lista).getByRole('button', { name: 'Ver el PDF de la factura 0003-00000012' }));
    await waitFor(() => expect(abrir).toHaveBeenCalledWith('blob:pdf', '_blank', 'noopener'));
    expect(ultima(llamadas, 'GET', '/facturas/1/pdf')?.autorizacion).toBe('Bearer token-1');
  });

  it('el administrador edita los datos del emisor, con validación del CUIT', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /facturacion/estado': () => json({ ...ESTADO_SIMULADO, configuracion: { ...CONFIG_COMPLETA, cuit: null, puntoVenta: null }, faltantes: ['CUIT', 'punto de venta'] }),
      'PATCH /facturacion/configuracion': () => json(CONFIG_COMPLETA),
    });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('button', { name: 'Datos del emisor' }));
    const dialogo = await screen.findByRole('dialog');
    await user.type(within(dialogo).getByLabelText('CUIT'), '20-11111111-1');
    await user.type(within(dialogo).getByLabelText('Punto de venta'), '3');
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialogo).findByText(/El CUIT no es válido/)).toBeInTheDocument();
    expect(ultima(llamadas, 'PATCH', '/facturacion/configuracion')).toBeUndefined();
    await user.clear(within(dialogo).getByLabelText('CUIT'));
    await user.type(within(dialogo).getByLabelText('CUIT'), '30-71234567-1');
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Datos del emisor guardados.')).toBeInTheDocument();
    expect(ultima(llamadas, 'PATCH', '/facturacion/configuracion')?.cuerpo).toMatchObject({ cuit: '30-71234567-1', puntoVenta: 3, condicionIva: 'responsable_inscripto', ambienteArca: 'homologacion' });
  });

  it('el vendedor ve las facturas pero no puede emitir ni cambiar los datos', async () => {
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/facturacion');
    expect(await screen.findByText('ARCA simulado')).toBeInTheDocument();
    expect(await screen.findByText('Pedido #1600 · Kiosco Don Pepe')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Emitir factura/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Datos del emisor' })).not.toBeInTheDocument();
  });
});

describe('facturas en otras pantallas', () => {
  it('un pedido entregado muestra su factura o el botón para emitirla', async () => {
    const user = userEvent.setup();
    servidor({
      'GET /pedidos/7': () => json(pedidoDetalle({ id: 7, numero: 1600, estado: 'entregado' })),
      'GET /facturas': () => json(pagina([])),
      'POST /pedidos/7/facturar': () => json(factura(), 201),
    });
    renderizar('/pedidos/7');
    const bloque = await screen.findByRole('region', { name: 'Factura' });
    expect(await within(bloque).findByText('Este pedido todavía no tiene factura.')).toBeInTheDocument();
    await user.click(within(bloque).getByRole('button', { name: 'Emitir factura' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Factura' })).toBeInTheDocument());
  });

  it('en el pedido entregado se puede anular su factura y se ve la factura anulada con su nota de crédito', async () => {
    const user = userEvent.setup();
    let anulada = false;
    const nota = { id: 2, numeroCompleto: '0003-00000003', fechaEmision: '2026-10-12' };
    servidor({
      'GET /pedidos/7': () => json(pedidoDetalle({ id: 7, numero: 1600, estado: 'entregado' })),
      'GET /facturas': () => json(pagina([anulada ? factura({ estado: 'anulada', motivoAnulacion: 'Dato mal cargado', notaCredito: nota }) : factura()])),
      'POST /facturas/1/anular': () => {
        anulada = true;
        return json(factura({ estado: 'anulada', motivoAnulacion: 'Dato mal cargado', notaCredito: nota }));
      },
    });
    renderizar('/pedidos/7');
    const bloque = await screen.findByRole('region', { name: 'Factura' });
    await user.click(await within(bloque).findByRole('button', { name: 'Anular la factura 0003-00000012' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Anular la factura?' });
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Dato mal cargado');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, anular factura' }));
    expect(await within(bloque).findByText(/Factura anulada con la nota de crédito 0003-00000003/)).toBeInTheDocument();
    expect(await within(bloque).findByText(/Motivo: Dato mal cargado/)).toBeInTheDocument();
    expect(within(bloque).getByRole('button', { name: 'Ver el PDF de la nota de crédito 0003-00000003' })).toBeInTheDocument();
    // Ya no tiene factura vigente: se puede emitir una nueva.
    expect(within(bloque).getByRole('button', { name: 'Emitir factura' })).toBeInTheDocument();
  });

  it('el comercio descarga sus facturas desde Mi cuenta', async () => {
    servidor(
      {
        'GET /mi-cuenta': () => json({ comercio: { id: 5, nombre: 'Kiosco Don Pepe' }, saldo: '0.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, deudas: [] }),
        'GET /mi-cuenta/movimientos': () => json(pagina([], 10)),
        'GET /mi-cuenta/pagos': () => json(pagina([], 10)),
        'GET /mi-comercio': () => json({ id: 5, nombre: 'Kiosco Don Pepe', zona: null, cuenta: { saldo: '0.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, excedido: false } }),
      },
      PERFIL_COMERCIO,
    );
    renderizar('/cuenta');
    const seccion = await screen.findByRole('region', { name: 'Mis facturas' });
    expect(await within(seccion).findByText('Factura A 0003-00000012')).toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: /Ver el PDF/ })).toBeInTheDocument();
  });

  it('el comercio ve una factura anulada marcada, con su nota de crédito para descargar', async () => {
    servidor(
      {
        'GET /facturas': () => json(pagina([factura({ estado: 'anulada', motivoAnulacion: 'CUIT mal cargado', notaCredito: { id: 2, numeroCompleto: '0003-00000003', fechaEmision: '2026-10-12' } })])),
        'GET /mi-cuenta': () => json({ comercio: { id: 5, nombre: 'Kiosco Don Pepe' }, saldo: '0.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, deudas: [] }),
        'GET /mi-cuenta/movimientos': () => json(pagina([], 10)),
        'GET /mi-cuenta/pagos': () => json(pagina([], 10)),
        'GET /mi-comercio': () => json({ id: 5, nombre: 'Kiosco Don Pepe', zona: null, cuenta: { saldo: '0.00', vencido: '0.00', limiteCredito: null, creditoDisponible: null, excedido: false } }),
      },
      PERFIL_COMERCIO,
    );
    renderizar('/cuenta');
    const seccion = await screen.findByRole('region', { name: 'Mis facturas' });
    expect(await within(seccion).findByText(/Anulada con la nota de crédito A 0003-00000003 · CUIT mal cargado/)).toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: 'Ver el PDF de la nota de crédito 0003-00000003' })).toBeInTheDocument();
  });
});
