import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ResumenDelDia } from '../src/api/asistente';
import type { ResumenVentas } from '../src/api/reportes';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const anio = new Date().getFullYear();
const VENTAS: ResumenVentas = {
  mes: { desde: `${anio}-10-01`, hasta: `${anio}-11-01` },
  ventasMes: '1200000.00',
  ventasMesAnterior: '1000000.00',
  diaDelMes: 5,
  variacionPct: 20,
  pedidosMes: 24,
  ticketPromedio: '50000.00',
  ventasPorMes: Array.from({ length: 12 }, (_, i) => ({ mes: `${anio}-${String(i + 1).padStart(2, '0')}`, total: '100000.00' })),
  porZona: [],
  topProductos: [],
  pedidosPorConfirmar: { pendiente: 0, revisar: 0 },
};
const RESUMEN: ResumenDelDia = {
  fecha: '2026-10-13',
  resumen: 'Hoy conviene cobrar y reponer stock.',
  redactadoPor: 'ia',
  prioridades: [
    { id: 'cobro-3', tipo: 'cobro', texto: 'MiniMarket La Estrella debe $821.800 hace 16 días.', detalle: 'Vencido $821.800 · 16 días de atraso', accion: { tipo: 'mensaje', motivo: 'cobranza', comercioId: 3, nombre: 'MiniMarket La Estrella' } },
    { id: 'stock-bajo', tipo: 'stock', texto: 'Hay 4 productos con stock bajo.', detalle: '4 productos en el mínimo', accion: { tipo: 'ir', ruta: '/stock', texto: 'Ver stock' } },
    { id: 'ventas', tipo: 'ventas', texto: 'Las ventas del mes van bien.', detalle: '$1.200.000 en 24 pedidos', accion: null },
  ],
};

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, disponible = true) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /reportes/resumen': () => json(VENTAS),
    'GET /cobranzas/resumen': () => json({ cobradoMes: '0.00', cobradoMesAnterior: '0.00', cobradoMesAnteriorAlDia: '0.00', diaDelMes: 5, aCobrar: '0.00', vencido: '0.00', comerciosConDeuda: 0, comerciosVencidos: 0 }),
    'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 5 }),
    'GET /asistente/capacidades': () => json({ disponible }),
    'GET /asistente/resumen-del-dia': () => json(RESUMEN),
    ...extra,
  });
}
const abrir = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /Resumen del día/ }));
  return screen.getByRole('region', { name: 'Resumen del día' });
};
const posts = (llamadas: LlamadaRegistrada[], ruta: string) => llamadas.filter((l) => l.metodo === 'POST' && l.ruta === ruta);

describe('resumen del día en el Inicio', () => {
  it('viene cerrado y el asistente no trabaja (ni gasta) hasta que se lo despliega', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/');
    const boton = await screen.findByRole('button', { name: /Resumen del día/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Para atender hoy' })).not.toBeInTheDocument();
    await screen.findByText(/Ventas de/);
    expect(llamadas.some((l) => l.ruta === '/asistente/resumen-del-dia')).toBe(false);
    await user.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('Hoy conviene cobrar y reponer stock.')).toBeInTheDocument();
    expect(llamadas.filter((l) => l.ruta === '/asistente/resumen-del-dia')).toHaveLength(1);
    await user.click(boton); // se vuelve a cerrar
    expect(screen.queryByRole('list', { name: 'Para atender hoy' })).not.toBeInTheDocument();
  });

  it('muestra el resumen y las prioridades, cada una con su acción', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/');
    const tarjeta = await abrir(user);
    expect(await within(tarjeta).findByText('Hoy conviene cobrar y reponer stock.')).toBeInTheDocument();
    const lista = within(tarjeta).getByRole('list', { name: 'Para atender hoy' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3);
    expect(within(lista).getByRole('button', { name: 'Recordar pago' })).toBeInTheDocument();
    expect(within(lista).getByRole('link', { name: 'Ver stock' })).toHaveAttribute('href', '/stock');
    expect(within(tarjeta).getByText(/Priorizado y redactado por el asistente/)).toBeInTheDocument();
  });

  it('si el asistente no está activado o falla, la tarjeta no aparece y el resto del Inicio sigue', async () => {
    servidor({}, false);
    const { unmount } = renderizar('/');
    expect(await screen.findByText(/Ventas de/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Resumen del día' })).not.toBeInTheDocument();
    unmount();

    servidor({ 'GET /asistente/resumen-del-dia': () => errorApi(500, 'X', 'falló') });
    renderizar('/');
    expect(await screen.findByText(/Ventas de/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Resumen del día/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resumen del día' })).not.toBeInTheDocument());
  });

  it('«Actualizar» vuelve a pedir el resumen salteando lo guardado', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /asistente/resumen-del-dia': (_c, _h, consulta) => json(consulta.get('actualizar') === '1' ? { ...RESUMEN, resumen: 'Resumen nuevo.' } : RESUMEN) });
    renderizar('/');
    const tarjeta = await abrir(user);
    await within(tarjeta).findByText('Hoy conviene cobrar y reponer stock.');
    await user.click(within(tarjeta).getByRole('button', { name: 'Actualizar' }));
    expect(await within(tarjeta).findByText('Resumen nuevo.')).toBeInTheDocument();
    expect(llamadas.some((l) => l.metodo === 'GET' && l.ruta === '/asistente/resumen-del-dia' && l.consulta.actualizar === '1')).toBe(true);
  });

  it('«Recordar pago» redacta el mensaje, se puede editar, cambiar de tono y abrir en WhatsApp', async () => {
    const user = userEvent.setup();
    let n = 0;
    const { llamadas } = servidor({
      'POST /asistente/mensaje': () => json({ mensaje: n++ === 0 ? 'Hola, te escribimos por el pago.' : 'Necesitamos regularizar el pago.', telefono: '264 4000-000', comercio: { id: 3, nombre: 'MiniMarket La Estrella' } }),
    });
    renderizar('/');
    await abrir(user);
    await user.click(await screen.findByRole('button', { name: 'Recordar pago' }));
    const modal = await screen.findByRole('dialog');
    const caja = await within(modal).findByLabelText(/Mensaje/);
    expect(caja).toHaveValue('Hola, te escribimos por el pago.');
    expect(posts(llamadas, '/asistente/mensaje')[0]?.cuerpo).toEqual({ comercioId: 3, motivo: 'cobranza', tono: 'cordial' });

    await user.click(within(modal).getByRole('button', { name: 'Firme' }));
    await waitFor(() => expect(within(modal).getByLabelText(/Mensaje/)).toHaveValue('Necesitamos regularizar el pago.'));
    expect(posts(llamadas, '/asistente/mensaje')[1]?.cuerpo).toEqual({ comercioId: 3, motivo: 'cobranza', tono: 'firme' });

    await user.type(within(modal).getByLabelText(/Mensaje/), ' Gracias.');
    const enlace = within(modal).getByRole('link', { name: 'Abrir WhatsApp' });
    expect(enlace.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/549264/);
    expect(decodeURIComponent(enlace.getAttribute('href') ?? '')).toContain('Necesitamos regularizar el pago. Gracias.');
  });

  it('si el comercio no tiene teléfono, ofrece copiar el mensaje en lugar de WhatsApp; si falla la redacción lo explica', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /asistente/mensaje': () => json({ mensaje: 'Hola, ¿cómo andás?', telefono: null, comercio: { id: 3, nombre: 'MiniMarket La Estrella' } }) });
    const { unmount } = renderizar('/');
    await abrir(user);
    await user.click(await screen.findByRole('button', { name: 'Recordar pago' }));
    const modal = await screen.findByRole('dialog');
    expect(await within(modal).findByText(/no tiene teléfono cargado/)).toBeInTheDocument();
    expect(within(modal).queryByRole('link', { name: 'Abrir WhatsApp' })).not.toBeInTheDocument();
    expect(within(modal).getByRole('button', { name: 'Copiar mensaje' })).toBeEnabled();
    unmount();

    servidor({ 'POST /asistente/mensaje': () => errorApi(502, 'ASISTENTE_NO_DISPONIBLE', 'El asistente no pudo redactar el mensaje ahora.') });
    renderizar('/');
    await abrir(user);
    await user.click(await screen.findByRole('button', { name: 'Recordar pago' }));
    expect(await screen.findByText('El asistente no pudo redactar el mensaje ahora.')).toBeInTheDocument();
  });
});
