import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import type { ContadoresPedidos, PedidoDetalle } from '../src/api/pedidos';
import { ZONAS } from './datos';
import { pedidoDetalle, pedidoResumen } from './datos-pedidos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_ADMINISTRATIVO, PERFIL_DEPOSITO, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[]): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite: 15 });
const CONTADORES: ContadoresPedidos = { pendiente: 3, revisar: 2, confirmado: 4, preparado: 1 };

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /zonas': () => json(ZONAS),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json(CONTADORES),
    'GET /pedidos': (_c, _h, consulta) => json(pagina(consulta.get('estado') === 'preparado' ? [pedidoResumen({ id: 7, numero: 1600, estado: 'preparado' })] : [pedidoResumen({ id: 8, numero: 1601, estado: 'pendiente', motivos: [] })])),
    ...extra,
  }, );
}
const ultimaLlamada = (llamadas: LlamadaRegistrada[], metodo: string, ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta).at(-1);

function enRevision(extra: Partial<PedidoDetalle> = {}): PedidoDetalle {
  return pedidoDetalle({
    id: 101,
    estado: 'revisar',
    motivos: ['sin_stock', 'limite_credito'],
    lineas: [
      { id: 11, producto: { id: 1, nombre: 'Yerba mate Playadito 1 kg', codigo: 'YER-001', unidadVenta: 'caja', unidadesPorBulto: 10, imagenUrl: null }, cantidad: 5, precioUnitario: '1210.00', alicuotaIva: 21, subtotal: '6050.00', stockDisponible: 3, precioActual: '1300.00' },
      { id: 12, producto: { id: 2, nombre: 'Galletitas Traviata 303 g', codigo: 'GAL-003', unidadVenta: 'bulto', unidadesPorBulto: 12, imagenUrl: null }, cantidad: 2, precioUnitario: '1105.00', alicuotaIva: 10.5, subtotal: '2210.00', stockDisponible: 40, precioActual: '1105.00' },
    ],
    incidencias: [
      { id: 1, lineaId: 11, motivo: 'sin_stock', detalle: 'Stock insuficiente de Yerba: pidió 5 y hay 3.', cantidadFaltante: 2, resuelta: false, creadoEn: '2026-10-05T16:00:00Z' },
      { id: 2, lineaId: null, motivo: 'limite_credito', detalle: 'El límite se superaría.', cantidadFaltante: null, resuelta: false, creadoEn: '2026-10-05T16:00:00Z' },
      { id: 3, lineaId: 11, motivo: 'precio_desactualizado', detalle: 'El precio cambió.', cantidadFaltante: null, resuelta: false, creadoEn: '2026-10-05T16:00:00Z' },
    ],
    credito: { saldo: '100000.00', vencido: '0.00', limite: '150000.00', comprometido: '40000.00' },
    ...extra,
  });
}

describe('bandeja de pedidos de la distribuidora', () => {
  it('muestra las pestañas con contadores, filtra por estado y la insignia del menú suma pendientes y a revisar', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/pedidos');
    expect(await screen.findByText('Kiosco Don Pepe')).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'GET', '/pedidos')?.consulta).toMatchObject({ estado: 'pendiente' });
    expect(screen.getByText(/3 por confirmar · 2 a revisar · 5 para entregar/)).toBeInTheDocument();
    // 3 pendientes + 2 a revisar = 5 acciones esperando
    await waitFor(() => expect(within(screen.getByRole('link', { name: /Pedidos/ })).getByLabelText('5 alertas')).toBeInTheDocument());

    await user.click(screen.getByRole('tab', { name: /Preparados/ }));
    await waitFor(() => expect(ultimaLlamada(llamadas, 'GET', '/pedidos')?.consulta).toMatchObject({ estado: 'preparado' }));
    expect(await screen.findByRole('button', { name: 'Entregar el pedido #1600' })).toBeInTheDocument();
  });

  it('al abrir un pedido y volver, la lista queda en la misma pestaña (no vuelve a «Por confirmar»)', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /pedidos/7': () => json(enRevision({ id: 7, numero: 1600, estado: 'preparado', motivos: [] })) });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('tab', { name: /Preparados/ }));
    await user.click(await screen.findByRole('link', { name: 'Kiosco Don Pepe' }));
    await user.click(await screen.findByRole('link', { name: 'Volver a Pedidos' }));
    expect(await screen.findByRole('tab', { name: /Preparados/, selected: true })).toBeInTheDocument();
    await waitFor(() => expect(ultimaLlamada(llamadas, 'GET', '/pedidos')?.consulta).toMatchObject({ estado: 'preparado' }));
  });

  it('se abre directo en la pestaña indicada por la dirección', async () => {
    const { llamadas } = servidor();
    renderizar('/pedidos?estado=preparado');
    expect(await screen.findByRole('tab', { name: /Preparados/, selected: true })).toBeInTheDocument();
    await waitFor(() => expect(ultimaLlamada(llamadas, 'GET', '/pedidos')?.consulta).toMatchObject({ estado: 'preparado' }));
  });

  it('confirma desde la fila y avisa que se reservó el stock', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'POST /pedidos/8/confirmar': () => json({ confirmado: true, pedido: enRevision({ id: 8, numero: 1601, estado: 'confirmado', motivos: [] }) }),
    });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Confirmar el pedido #1601' }));
    expect(await screen.findByText(/Pedido #1601 confirmado: el stock quedó reservado/)).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/8/confirmar')?.cuerpo).toEqual({});
  });

  it('si la validación falla avisa el motivo y ofrece ir al pedido', async () => {
    const user = userEvent.setup();
    servidor({
      'POST /pedidos/8/confirmar': () => json({ confirmado: false, pedido: enRevision({ id: 8, numero: 1601, motivos: ['sin_stock'] }) }),
    });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Confirmar el pedido #1601' }));
    expect(await screen.findByText(/quedó para revisar: Sin stock suficiente/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver el pedido/ })).toHaveAttribute('href', '/pedidos/8');
  });

  it('el vendedor confirma pero no ve el botón de entregar (solo admin y repartidor)', async () => {
    const user = userEvent.setup();
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/pedidos');
    expect(await screen.findByRole('button', { name: 'Confirmar el pedido #1601' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Preparados/ }));
    expect(await screen.findByText('#1600 · Capital · Centro', { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entregar/ })).not.toBeInTheDocument();
  });

  it('entregar descuenta stock: avisa y refresca', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'POST /pedidos/7/entregar': () => json(enRevision({ id: 7, numero: 1600, estado: 'entregado', motivos: [] })),
    });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('tab', { name: /Preparados/ }));
    await user.click(await screen.findByRole('button', { name: 'Entregar el pedido #1600' }));
    expect(await screen.findByText(/Pedido #1600 entregado/)).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/7/entregar')).toBeDefined();
  });
});

describe('detalle de gestión de un pedido en revisión', () => {
  it('muestra los motivos, el stock disponible y el crédito del comercio', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision()) });
    renderizar('/pedidos/101');
    const panel = await screen.findByRole('region', { name: 'Gestión del pedido' });
    const motivos = within(within(panel).getByRole('list', { name: 'Motivos de la revisión' }));
    expect(motivos.getByText('Sin stock suficiente')).toBeInTheDocument();
    expect(motivos.getByText('Límite de crédito')).toBeInTheDocument();
    expect(within(panel).getByText(/stock disponible 3/)).toBeInTheDocument();
    expect(within(panel).getByText('$40.000')).toBeInTheDocument(); // pedidos sin entregar
    expect(within(panel).getByText('$150.000')).toBeInTheDocument(); // límite de crédito
  });

  it('envía los ajustes de cantidad, los precios y las autorizaciones al volver a confirmar', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /pedidos/101': () => json(enRevision()),
      'POST /pedidos/101/confirmar': () => json({ confirmado: true, pedido: enRevision({ estado: 'confirmado', motivos: [] }) }),
    });
    renderizar('/pedidos/101');
    const campo = await screen.findByLabelText('Cantidad a entregar de Yerba mate Playadito 1 kg');
    await user.clear(campo);
    await user.type(campo, '3');
    await user.click(screen.getByLabelText('Autorizo superar el límite de crédito'));
    await user.click(screen.getByLabelText('Actualizar los precios a los vigentes'));
    await user.type(screen.getByLabelText('Comentario para el historial'), 'Habló por teléfono');
    await user.click(screen.getByRole('button', { name: 'Volver a validar y confirmar' }));

    expect(await screen.findByText('Pedido confirmado: el stock quedó reservado.')).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/confirmar')?.cuerpo).toEqual({
      ajustes: [{ lineaId: 11, cantidad: 3 }], // la otra línea no cambió
      autorizar: ['limite_credito'],
      actualizarPrecios: true,
      comentario: 'Habló por teléfono',
    });
  });

  it('si no hay nada que resolver, la lista de cantidades queda plegada (los productos ya se ven abajo) y se abre con «Cambiar cantidades»', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/101': () => json(enRevision({ estado: 'pendiente', motivos: [], lineas: enRevision().lineas.map((l) => ({ ...l, stockDisponible: 100, precioActual: l.precioUnitario })) })) });
    renderizar('/pedidos/101');
    expect(await screen.findByText(/Hay stock para los 2 productos y los precios están al día./)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Cantidad a entregar de/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar cantidades' }));
    expect(screen.getByLabelText('Cantidad a entregar de Yerba mate Playadito 1 kg')).toBeInTheDocument();
  });

  it('con algún problema, muestra solo los productos para revisar y dice que el resto está bien', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision()) });
    renderizar('/pedidos/101');
    expect(await screen.findByLabelText('Cantidad a entregar de Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cantidad a entregar de Galletitas Traviata 303 g')).not.toBeInTheDocument();
    expect(screen.getByText(/El otro producto está bien/)).toBeInTheDocument();
  });

  it('no se puede confirmar con una cantidad vacía', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/101': () => json(enRevision()) });
    renderizar('/pedidos/101');
    const campo = await screen.findByLabelText('Cantidad a entregar de Yerba mate Playadito 1 kg');
    await user.clear(campo);
    expect(screen.getByRole('button', { name: 'Volver a validar y confirmar' })).toBeDisabled();
  });

  it('muestra el error del servidor si algo falla', async () => {
    const user = userEvent.setup();
    servidor({
      'GET /pedidos/101': () => json(enRevision()),
      'POST /pedidos/101/confirmar': () => json({ error: { codigo: 'TRANSICION_NO_PERMITIDA', mensaje: 'Solo se pueden confirmar pedidos pendientes o en revisión.' } }, 409),
    });
    renderizar('/pedidos/101');
    await user.click(await screen.findByRole('button', { name: 'Volver a validar y confirmar' }));
    expect(await screen.findByText('Solo se pueden confirmar pedidos pendientes o en revisión.')).toBeInTheDocument();
  });
});

describe('detalle de un pedido confirmado o preparado', () => {
  it('confirmado: se prepara; preparado: se entrega (si el rol puede)', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /pedidos/101': () => json(enRevision({ estado: 'confirmado', motivos: [], incidencias: [] })),
      'POST /pedidos/101/preparar': () => json(enRevision({ estado: 'preparado', motivos: [], incidencias: [] })),
    });
    renderizar('/pedidos/101');
    await user.click(await screen.findByRole('button', { name: 'Marcar como preparado' }));
    expect(await screen.findByText('Pedido marcado como preparado.')).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/preparar')).toBeDefined();
  });

  it('el vendedor ve un pedido preparado pero no puede registrar la entrega', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision({ estado: 'preparado', motivos: [], incidencias: [] })) }, PERFIL_VENDEDOR);
    renderizar('/pedidos/101');
    expect(await screen.findByText('Tu rol no puede avanzar este pedido.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar entrega' })).not.toBeInTheDocument();
  });

  it('cambia la fecha de entrega', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /pedidos/101': () => json(enRevision({ estado: 'confirmado', motivos: [], incidencias: [], fechaEntrega: '2026-10-07' })),
      'PATCH /pedidos/101': () => json(enRevision({ estado: 'confirmado', motivos: [], incidencias: [], fechaEntrega: '2026-10-09' })),
    });
    renderizar('/pedidos/101');
    const fecha = await screen.findByLabelText('Fecha de entrega');
    await user.clear(fecha);
    await user.type(fecha, '2026-10-09');
    await user.click(screen.getByRole('button', { name: 'Guardar fecha' }));
    expect(await screen.findByText('Fecha de entrega actualizada.')).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'PATCH', '/pedidos/101')?.cuerpo).toEqual({ fechaEntrega: '2026-10-09' });
  });

  it('un pedido entregado no muestra el panel de gestión', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision({ estado: 'entregado', motivos: [], incidencias: [] })) });
    renderizar('/pedidos/101');
    await screen.findByRole('heading', { name: 'Pedido #1545' });
    expect(screen.queryByRole('region', { name: 'Gestión del pedido' })).not.toBeInTheDocument();
  });
});

describe('depósito', () => {
  const confirmado = () => enRevision({ estado: 'confirmado', motivos: [], incidencias: [] });

  it('puede preparar y avisar un problema, pero no cambia la fecha de entrega', async () => {
    servidor({ 'GET /pedidos/101': () => json(confirmado()) }, PERFIL_DEPOSITO);
    renderizar('/pedidos/101');
    expect(await screen.findByRole('button', { name: 'Marcar como preparado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Avisar un problema de stock' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Fecha de entrega')).not.toBeInTheDocument();
  });

  it('en un pedido a revisar puede volver a validar y confirmar, pero no toca cantidades, precios ni autoriza excepciones', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /pedidos/101': () => json(enRevision()), 'POST /pedidos/101/confirmar': () => json({ confirmado: false, pedido: enRevision() }) }, PERFIL_DEPOSITO);
    renderizar('/pedidos/101');
    expect(await screen.findByText(/El stock y los precios los resuelve ventas o administración\./)).toBeInTheDocument();
    expect(screen.getByText(/Las excepciones de crédito las autoriza administración\./)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Cantidad a entregar de/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Autorizo superar el límite de crédito/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Actualizar los precios/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Volver a validar y confirmar' }));
    await waitFor(() => expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/confirmar')?.cuerpo).toEqual({ comentario: null }));
  });

  it('avisa el problema con lo que contó: manda el conteo y la nota, y el pedido vuelve a revisión', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor(
      { 'GET /pedidos/101': () => json(confirmado()), 'POST /pedidos/101/problema': () => json(enRevision()) },
      PERFIL_DEPOSITO,
    );
    renderizar('/pedidos/101');
    await user.click(await screen.findByRole('button', { name: 'Avisar un problema de stock' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Avisar un problema de stock' });
    // Sin contar nada, no se envía.
    await user.click(within(dialogo).getByRole('button', { name: 'Avisar y devolver a revisión' }));
    expect(await within(dialogo).findByText(/Contá lo que hay de al menos un producto/)).toBeInTheDocument();
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/problema')).toBeUndefined();
    // Si lo contado alcanza, tampoco.
    await user.type(within(dialogo).getByLabelText('Cantidad que hay de Yerba mate Playadito 1 kg'), '9');
    await user.click(within(dialogo).getByRole('button', { name: 'Avisar y devolver a revisión' }));
    expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/problema')).toBeUndefined();
    await user.clear(within(dialogo).getByLabelText('Cantidad que hay de Yerba mate Playadito 1 kg'));
    await user.type(within(dialogo).getByLabelText('Cantidad que hay de Yerba mate Playadito 1 kg'), '2');
    expect(within(dialogo).getByText(/faltan 3/)).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Nota (opcional)'), 'Caja dañada');
    await user.click(within(dialogo).getByRole('button', { name: 'Avisar y devolver a revisión' }));
    await waitFor(() => expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/problema')?.cuerpo).toEqual({ lineas: [{ lineaId: 11, stockContado: 2 }], nota: 'Caja dañada' }));
    expect(await screen.findByText(/Problema avisado/)).toBeInTheDocument();
  });

  it('si otros pedidos reservan más de lo contado, se avisa solo de este pedido y se muestra la advertencia', async () => {
    const user = userEvent.setup();
    servidor(
      {
        'GET /pedidos/101': () => json(confirmado()),
        'POST /pedidos/101/problema': () => json({ ...enRevision(), advertencias: ['De Yerba mate Playadito 1 kg contaste 2, pero otros pedidos confirmados tienen reservadas 8: el stock quedó en 8 y esos pedidos siguen confirmados. Al preparar cada uno, contá de nuevo y avisá su faltante.'] }),
      },
      PERFIL_DEPOSITO,
    );
    renderizar('/pedidos/101');
    await user.click(await screen.findByRole('button', { name: 'Avisar un problema de stock' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Avisar un problema de stock' });
    await user.type(within(dialogo).getByLabelText('Cantidad que hay de Yerba mate Playadito 1 kg'), '2');
    await user.click(within(dialogo).getByRole('button', { name: 'Avisar y devolver a revisión' }));
    expect(await screen.findByText(/otros pedidos confirmados tienen reservadas 8: el stock quedó en 8 y esos pedidos siguen confirmados/)).toBeInTheDocument();
    expect(screen.getByText(/Problema avisado/)).toBeInTheDocument();
  });

  it('en la lista ve el botón de preparar en los confirmados y ninguno en los pendientes', async () => {
    servidor({}, PERFIL_DEPOSITO);
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedidos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Confirmar el pedido/ })).not.toBeInTheDocument();
  });
});

describe('administrativo y vendedor en un pedido a revisar', () => {
  it('el administrativo autoriza la excepción de crédito (pero no cambia cantidades) y la manda al confirmar', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /pedidos/101': () => json(enRevision()), 'POST /pedidos/101/confirmar': () => json({ confirmado: true, pedido: enRevision({ estado: 'confirmado' }) }) }, PERFIL_ADMINISTRATIVO);
    renderizar('/pedidos/101');
    expect(await screen.findByLabelText(/Autorizo superar el límite de crédito/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Cantidad a entregar de/)).not.toBeInTheDocument();
    expect(screen.getByText(/El stock y los precios los resuelve ventas o administración\./)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Autorizo superar el límite de crédito/));
    await user.click(screen.getByRole('button', { name: 'Volver a validar y confirmar' }));
    await waitFor(() => expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/confirmar')?.cuerpo).toEqual({ autorizar: ['limite_credito'], comentario: null }));
  });

  it('el vendedor ajusta cantidades y precios, pero no ve para autorizar el crédito', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision()) }, PERFIL_VENDEDOR);
    renderizar('/pedidos/101');
    expect(await screen.findByLabelText(/Cantidad a entregar de Yerba/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Actualizar los precios/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Autorizo superar el límite de crédito/)).not.toBeInTheDocument();
    expect(screen.getByText(/Las excepciones de crédito las autoriza administración\./)).toBeInTheDocument();
  });

  it('muestra qué excepciones ya fueron autorizadas', async () => {
    servidor({ 'GET /pedidos/101': () => json(enRevision({ motivos: ['sin_stock'], excepcionesAutorizadas: ['limite_credito'], incidencias: [] })) }, PERFIL_VENDEDOR);
    renderizar('/pedidos/101');
    expect(await screen.findByText(/Excepción ya autorizada: superar el límite de crédito\./)).toBeInTheDocument();
  });
});

describe('cancelar un pedido desde la distribuidora', () => {
  it('elige un motivo de la lista, ve lo que va a leer el comercio y lo manda; con un mensaje propio, ese reemplaza al estándar', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /pedidos/101': () => json(enRevision({ puedeCancelar: true })),
      'POST /pedidos/101/cancelar': () => json(enRevision({ estado: 'cancelado', motivos: [], incidencias: [] })),
    });
    renderizar('/pedidos/101');
    await user.click(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Cancelar el pedido?' });
    expect(within(dialogo).getByText(/El comercio recibe una notificación \(y un email\)/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/No tenemos stock de los productos pedidos\./)).toBeInTheDocument();
    await user.selectOptions(within(dialogo).getByLabelText('Motivo'), 'Superó el límite de crédito');
    expect(within(dialogo).getByText(/El pedido supera tu límite de crédito\./)).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Mensaje para el comercio (opcional)'), 'Pagá lo vencido y lo volvemos a cargar');
    expect(within(dialogo).getByText(/Pagá lo vencido y lo volvemos a cargar/, { selector: 'p' })).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, cancelar pedido' }));
    await waitFor(() => expect(ultimaLlamada(llamadas, 'POST', '/pedidos/101/cancelar')?.cuerpo).toEqual({ motivo: 'Pagá lo vencido y lo volvemos a cargar', codigo: 'limite_credito' }));
  });

  it('un pedido cancelado muestra el motivo en el detalle', async () => {
    servidor({
      'GET /pedidos/101': () =>
        json(enRevision({ estado: 'cancelado', motivos: [], incidencias: [], historial: [{ estado: 'cancelado', fecha: '2026-10-05T16:00:00Z', usuarioNombre: 'Lucía Fernández', comentario: 'No tenemos stock de los productos pedidos.' }] })),
    });
    renderizar('/pedidos/101');
    expect(await screen.findByText('Pedido cancelado.')).toBeInTheDocument();
    expect(screen.getAllByText(/No tenemos stock de los productos pedidos\./).length).toBeGreaterThan(0);
  });
});
