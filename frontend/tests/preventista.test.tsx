import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Perfil } from '../src/api/auth';
import { COMERCIOS, detalle, productoCatalogo, ZONAS } from './datos';
import { pedidoDetalle, pedidoResumen } from './datos-pedidos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_DEPOSITO, rutasConSesion } from './servidor-falso';

const PERFIL_PREVENTISTA: Perfil = {
  ...PERFIL_ADMIN,
  id: 9,
  nombre: 'Pablo Medina',
  email: 'preventista@marquez.test',
  rol: 'preventista',
  permisos: ['comercios:ver', 'productos:ver', 'pedidos:crear', 'pedidos:ver_cartera'],
};

const YERBA = productoCatalogo();

const visita = (extra: Record<string, unknown>) => ({ id: 1, nombre: 'Kiosco Don Pepe', direccion: 'Av. Libertador 100', telefono: null, zona: 'Capital', proximaEntrega: '2026-11-25', ultimoPedido: '2026-11-20', diasSinPedir: 4, pedidoEnCurso: false, pedidoEnCursoId: null, deudaVencida: '0.00', ...extra });
const RESUMEN = {
  mes: { desde: '2026-11-01', hasta: '2026-12-01' },
  ventasMes: '1200000.00',
  ventasMesAnterior: '1000000.00',
  pedidosEntregados: 12,
  cargadosPorMi: 5,
  comisionPorcentaje: 3,
  comisionEstimada: '36000.00',
  diasSinPedir: 21,
  visitas: [
    visita({ pedidoEnCurso: true, pedidoEnCursoId: 1590 }),
    visita({ id: 2, nombre: 'Kiosco La Esquina', diasSinPedir: 30, deudaVencida: '50000.00' }),
    visita({ id: 3, nombre: 'Almacén Rawson', zona: 'Rawson', proximaEntrega: '2026-11-26', diasSinPedir: null }),
  ],
};

function servidor() {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_PREVENTISTA),
    'GET /preventistas/mi-resumen': () => json(RESUMEN),
    'GET /comercios/1': () => json(detalle({ preventista: { id: 9, nombre: 'Pablo Medina' } })),
    'GET /catalogo': () => json({ datos: [YERBA], total: 1, pagina: 1, limite: 20 }),
    'GET /categorias': () => json([{ id: 1, nombre: 'Yerbas e infusiones' }, { id: 2, nombre: 'Bebidas' }]),
    'GET /pedidos/ultimo/repetir': () => json({ pedido: { id: 1500, numero: 1500, creadoEn: '2026-11-10T15:00:00.000Z' }, lineas: [{ productoId: 5, nombre: 'Azúcar Ledesma 1 kg', codigo: null, imagenUrl: null, unidadVenta: 'caja', unidadesPorBulto: 10, cantidad: 3, precio: '12500.00', alicuotaIva: 21, disponibilidad: 'disponible' }], omitidos: ['Producto discontinuado'] }),
    'POST /pedidos': () => json({ id: 77, numero: 1601, comercio: { id: 1, nombre: 'Kiosco Don Pepe' } }, 201),
    'GET /pedidos/77': () => json({ id: 77 }),
  });
}

describe('preventista', () => {
  it('en el inicio ve sus ventas del mes, su comisión y la ruta de visitas agrupada por reparto', async () => {
    servidor();
    renderizar('/');
    expect(await screen.findByText('$1.200.000')).toBeInTheDocument();
    expect(screen.getByText('▲ +20 %')).toHaveClass('text-exito');
    expect(screen.getByText('contra el mismo tramo del mes pasado')).toBeInTheDocument();
    expect(screen.getByText('5 los cargaste vos y 7 los hizo el comercio')).toBeInTheDocument();
    expect(screen.getByText('$36.000')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Reparto del miércoles 25\/11\/2026 · Capital/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Reparto del jueves 26\/11\/2026 · Rawson/ })).toBeInTheDocument();
    expect(screen.getByText('Hace 30 días que no pide')).toBeInTheDocument();
    expect(screen.getByText('Deuda vencida $50.000')).toBeInTheDocument();
    expect(screen.getByText('Nunca pidió')).toBeInTheDocument();
    // A los que todavía no pidieron se les puede tomar el pedido; los que ya pidieron quedan plegados aparte.
    expect(screen.getAllByRole('link', { name: 'Tomar pedido' })[0]).toHaveAttribute('href', '/pedidos/tomar/2');
    expect(screen.getByRole('heading', { name: 'Para visitar (2)' })).toBeInTheDocument();
    expect(screen.queryByText('Ya tiene un pedido en curso')).not.toBeInTheDocument();
  });

  it('los comercios que ya pidieron van en una lista aparte, plegada: se despliega para ver el pedido o tomar otro', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/');
    const boton = await screen.findByRole('button', { name: /Ya pidieron \(1\)/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    await user.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Ya tiene un pedido en curso')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver pedido' })).toHaveAttribute('href', '/pedidos/1590');
    expect(screen.getByRole('link', { name: 'Tomar otro' })).toHaveAttribute('href', '/pedidos/tomar/1');
  });

  it('si todos los comercios ya pidieron, la lista de «Ya pidieron» se muestra sola y se avisa que no queda nadie por visitar', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /preventistas/mi-resumen': () => json({ ...RESUMEN, visitas: [visita({ pedidoEnCurso: true, pedidoEnCursoId: 1590 })] }),
    });
    renderizar('/');
    expect(await screen.findByText('¡Todos tus comercios ya tienen un pedido en curso!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver pedido' })).toBeInTheDocument();
  });

  it('el título de la lista de comercios dice «Mi cartera» (como el menú), no «Comercios»', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /comercios': () => json({ datos: [], total: 0, pagina: 1, limite: 20 }),
      'GET /zonas': () => json([]),
    });
    renderizar('/comercios');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi cartera' })).toBeInTheDocument();
    expect(await screen.findByText('Todavía no tenés comercios asignados')).toBeInTheDocument();
  });

  it('en Mi cartera, cada comercio dice en qué anda con sus pedidos en vez de la condición fiscal', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /preventistas/mi-resumen': () => json({ ...RESUMEN, visitas: [visita({ id: COMERCIOS[0]!.id, diasSinPedir: 30 })] }),
      'GET /comercios': () => json({ datos: COMERCIOS.slice(0, 1), total: 1, pagina: 1, limite: 20 }),
      'GET /zonas': () => json(ZONAS),
    });
    renderizar('/comercios');
    expect(await screen.findByText('Hace 30 días que no pide')).toHaveClass('text-aviso');
    expect(screen.getByRole('columnheader', { name: 'Pedidos' })).toBeInTheDocument();
  });

  it('en el catálogo se le explica cómo cargar un pedido (desde un comercio de su cartera)', async () => {
    servidor();
    renderizar('/catalogo');
    expect(await screen.findByText(/Para cargar un pedido, entrá a un comercio de tu cartera/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Mi cartera →' })).toHaveAttribute('href', '/comercios');
  });

  it('toma el pedido a nombre del comercio: lo manda con el comercio, el precio que vio y una clave de envío', async () => {
    const { llamadas } = servidor();
    renderizar('/pedidos/tomar/1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido para Kiosco Don Pepe' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: `Agregar ${YERBA.nombre}` }));
    await userEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/pedidos')).toBe(true));
    const cuerpo = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/pedidos')!.cuerpo as Record<string, unknown>;
    expect(cuerpo).toMatchObject({ comercioId: 1, lineas: [{ productoId: YERBA.id, cantidad: 1, precioEsperado: YERBA.precio }], observaciones: null });
    expect(cuerpo.claveIdempotencia).toEqual(expect.any(String));
  });

  it('en la toma de pedido se filtra por categoría y se pueden ver más productos', async () => {
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /comercios/1': () => json(detalle()),
      'GET /categorias': () => json([{ id: 2, nombre: 'Bebidas' }]),
      'GET /catalogo': () => json({ datos: Array.from({ length: 20 }, (_, i) => productoCatalogo({ id: i + 1, nombre: `Producto ${i + 1}` })), total: 25, pagina: 1, limite: 20 }),
    });
    renderizar('/pedidos/tomar/1');
    await userEvent.click(await screen.findByRole('button', { name: 'Ver más productos (quedan 5)' }));
    await waitFor(() => expect(llamadas.some((l) => l.ruta === '/catalogo' && l.consulta?.limite === '40')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Bebidas' }));
    await waitFor(() => expect(llamadas.some((l) => l.ruta === '/catalogo' && l.consulta?.categoriaId === '2' && l.consulta?.limite === '20')).toBe(true));
  });

  it('repite el último pedido del comercio y avisa lo que ya no está en el catálogo', async () => {
    const { llamadas } = servidor();
    renderizar('/pedidos/tomar/1');
    await userEvent.click(await screen.findByRole('button', { name: /Repetir el último pedido \(#1500 del 10\/11\/2026\)/ }));
    const resumen = within(screen.getByRole('complementary', { name: 'Resumen del pedido' }));
    expect(resumen.getByText('Azúcar Ledesma 1 kg')).toBeInTheDocument();
    expect(resumen.getByRole('textbox', { name: 'Cantidad de Azúcar Ledesma 1 kg' })).toHaveValue('3');
    expect(screen.getByText('Producto discontinuado')).toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/pedidos/ultimo/repetir')?.consulta).toMatchObject({ comercioId: '1' });
  });

  it('lo cargado queda guardado en el dispositivo: al volver a la pantalla sigue ahí', async () => {
    localStorage.clear();
    servidor();
    const { unmount } = renderizar('/pedidos/tomar/1');
    await userEvent.click(await screen.findByRole('button', { name: `Agregar ${YERBA.nombre}` }));
    expect(within(screen.getByRole('complementary', { name: 'Resumen del pedido' })).getByText(YERBA.nombre)).toBeInTheDocument();
    unmount();

    servidor();
    renderizar('/pedidos/tomar/1');
    expect(await within(await screen.findByRole('complementary', { name: 'Resumen del pedido' })).findByText(YERBA.nombre)).toBeInTheDocument();
    localStorage.clear();
  });

  it('dicta o escribe el pedido del comercio y, revisado, se suma al pedido que está tomando', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /comercios/1': () => json(detalle()),
      'GET /categorias': () => json([]),
      'GET /catalogo': () => json({ datos: [YERBA], total: 1, pagina: 1, limite: 20 }),
      'GET /sugerencias/capacidades': () => json({ pedidoPorTexto: true }),
      'POST /sugerencias/texto': () => json({ lineas: [{ producto: YERBA, cantidad: 2, texto: 'dos yerbas' }], dudas: [], noEncontrado: [] }),
    });
    renderizar('/pedidos/tomar/1');
    await user.click(await screen.findByRole('button', { name: /Dictá o escribí el pedido del comercio/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Dictá el pedido del comercio' });
    await user.type(within(dialogo).getByRole('textbox'), 'dos yerbas');
    await user.click(within(dialogo).getByRole('button', { name: 'Armar mi pedido' }));
    await user.click(await within(dialogo).findByRole('button', { name: /^Agregar al pedido \(1\)/ }));
    expect(await within(await screen.findByRole('complementary', { name: 'Resumen del pedido' })).findByText(YERBA.nombre)).toBeInTheDocument();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/sugerencias/texto')).toBe(true);
    localStorage.clear();
  });

  it('un producto se saca del pedido desde el propio resumen (con una unidad, el «−» es un tacho)', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    servidor();
    renderizar('/pedidos/tomar/1');
    await user.click(await screen.findByRole('button', { name: `Agregar ${YERBA.nombre}` }));
    const resumen = within(await screen.findByRole('complementary', { name: 'Resumen del pedido' }));
    expect(resumen.getByText(YERBA.nombre)).toBeInTheDocument();
    await user.click(resumen.getByRole('button', { name: `Quitar ${YERBA.nombre} del pedido` }));
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Resumen del pedido' })).toHaveTextContent('Todavía no agregaste productos'));
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeDisabled();
    localStorage.clear();
  });

  it('desde la ruta, un comercio con pedido en curso ofrece «Ver pedido» (que se abre) y «Tomar otro»', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /preventistas/mi-resumen': () => json(RESUMEN),
      'GET /pedidos/1590': () => json({ id: 1590, numero: 1590, estado: 'pendiente', fechaEntrega: '2026-11-25', total: '1000.00', subtotalNeto: '826.45', totalIva: '173.55', observaciones: null, creadoEn: '2026-11-23T12:00:00.000Z', creadoPor: 'Pablo Medina', comercio: { id: 1, nombre: 'Kiosco Don Pepe', zona: 'Capital', direccion: null, telefono: null }, lineas: [], incidencias: [], historial: [], puedeCancelar: true, excepcionesAutorizadas: [] }),
    });
    renderizar('/');
    // Los que ya pidieron están plegados: se despliegan para ver el pedido.
    await user.click(await screen.findByRole('button', { name: /Ya pidieron/ }));
    const ver = await screen.findByRole('link', { name: 'Ver pedido' });
    expect(screen.getAllByRole('link', { name: 'Tomar otro' })[0]).toHaveAttribute('href', '/pedidos/tomar/1');
    await user.click(ver);
    // Antes del arreglo, esta pantalla decía «no tenés acceso a esta sección» para el preventista.
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido #1590' })).toBeInTheDocument();
    expect(screen.queryByText(/No tenés acceso/i)).not.toBeInTheDocument();
  });
});

describe('pedidos de la cartera', () => {
  it('cada pedido dice quién lo cargó: el preventista, el comercio o alguien de la distribuidora', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /pedidos': () => json({
        datos: [
          pedidoResumen({ id: 1, numero: 1, cargadoPor: { id: 9, nombre: 'Pablo Medina', esComercio: false } }),
          pedidoResumen({ id: 2, numero: 2, cargadoPor: { id: 40, nombre: 'Raquel Montenegro', esComercio: true } }),
          pedidoResumen({ id: 3, numero: 3, cargadoPor: { id: 2, nombre: 'Lucía Fernández', esComercio: false } }),
        ],
        total: 3, pagina: 1, limite: 15,
      }),
    });
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedidos de tu cartera' })).toBeInTheDocument();
    expect(await screen.findByText(/Lo cargaste vos/)).toBeInTheDocument();
    expect(screen.getByText(/Lo hizo el comercio/)).toBeInTheDocument();
    expect(screen.getByText(/Lo cargó Lucía Fernández/)).toBeInTheDocument();
  });
});

describe('comisión de cada pedido', () => {
  const COMISION = { porcentaje: 3, monto: '7260.00', situacion: 'estimada' as const };

  it('en su lista, el preventista ve cuánto le deja cada pedido (en verde la ya ganada)', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /pedidos': () => json({
        datos: [pedidoResumen({ id: 1, numero: 1, miComision: COMISION }), pedidoResumen({ id: 2, numero: 2, estado: 'entregado', miComision: { ...COMISION, monto: '1500.00', situacion: 'ganada' } })],
        total: 2, pagina: 1, limite: 15,
      }),
    });
    renderizar('/pedidos');
    expect(await screen.findByText('Comisión $7.260')).toHaveAttribute('title', 'Se cobra cuando se entregue');
    expect(screen.getByText('Comisión $1.500')).toHaveClass('text-exito');
  });

  it('en el detalle, el administrador ve de qué preventista es el pedido y su comisión', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /pedidos/5': () => json(pedidoDetalle({ id: 5, estado: 'entregado', preventista: { id: 9, nombre: 'Pablo Medina', comision: { ...COMISION, situacion: 'ganada' } } })),
    });
    renderizar('/pedidos/5');
    const ficha = await screen.findByRole('region', { name: 'Datos de entrega' });
    expect(within(ficha).getByText('Preventista')).toBeInTheDocument();
    expect(within(ficha).getByText('Pablo Medina')).toBeInTheDocument();
    expect(within(ficha).getByText('$7.260')).toHaveClass('text-exito');
    expect(within(ficha).getByText(/^Comisión/)).toHaveTextContent('Comisión $7.260 (3 %) · ganada');
  });

  it('el depósito ve solo el nombre del preventista; el preventista ve «Tu comisión»', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_DEPOSITO),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /pedidos/5': () => json(pedidoDetalle({ id: 5, estado: 'preparado', preventista: { id: 9, nombre: 'Pablo Medina' } })),
      'GET /pedidos/5/seguimiento': () => json(null),
    });
    const { unmount } = renderizar('/pedidos/5');
    const ficha = await screen.findByRole('region', { name: 'Datos de entrega' });
    expect(within(ficha).getByText('Pablo Medina')).toBeInTheDocument();
    expect(within(ficha).queryByText(/Comisión/)).not.toBeInTheDocument();
    unmount();

    instalarServidorFalso({
      ...rutasConSesion(PERFIL_PREVENTISTA),
      'GET /pedidos/6': () => json(pedidoDetalle({ id: 6, preventista: { id: 9, nombre: 'Pablo Medina', comision: COMISION } })),
    });
    renderizar('/pedidos/6');
    const suya = await screen.findByRole('region', { name: 'Datos de entrega' });
    expect(within(suya).getByText('Vos')).toBeInTheDocument();
    expect(within(suya).getByText(/Tu comisión/)).toHaveTextContent('Tu comisión $7.260 (3 %) · se cobra si se entrega');
  });
});

describe('el administrador asigna la cartera', () => {
  const PREVENTISTAS = [{ id: 9, nombre: 'Pablo Medina', comercios: 11 }, { id: 10, nombre: 'Romina Sosa', comercios: 13 }];

  it('por zona: muestra cuántos comercios toca (por defecto, solo los sin preventista) y los asigna de una vez', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /zonas': () => json(ZONAS),
      'GET /comercios/preventistas': () => json(PREVENTISTAS),
      'GET /comercios': (_c, _h, q) => json({ datos: COMERCIOS.slice(0, 1), total: q.get('preventistaId') === 'sin' ? 3 : 9, pagina: 1, limite: 20 }),
      'POST /comercios/asignar-zona': () => json({ asignados: 3, zona: 'Capital · Centro' }),
    });
    renderizar('/comercios');
    await user.click(await screen.findByRole('button', { name: 'Asignar preventista por zona' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Asignar preventista por zona' });
    await user.selectOptions(within(dialogo).getByLabelText('Zona'), '1');
    await user.selectOptions(within(dialogo).getByLabelText('Preventista'), '10');
    expect(await within(dialogo).findByText(/La zona tiene 9 comercios; 3 sin preventista/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('status')).toHaveTextContent('hasta 3');

    // Destildando «solo los que no tienen preventista», se tocan todos los de la zona.
    await user.click(within(dialogo).getByRole('checkbox'));
    expect(within(dialogo).getByRole('status')).toHaveTextContent('hasta 9');
    await user.click(within(dialogo).getByRole('checkbox'));

    await user.click(within(dialogo).getByRole('button', { name: 'Asignar' }));
    expect(await within(dialogo).findByText('Se asignaron 3 comercios de Capital · Centro.')).toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/comercios/asignar-zona')?.cuerpo).toEqual({ zonaId: 1, preventistaId: 10, soloSinPreventista: true });
  });

  it('en la ficha de un comercio se elige el preventista que se quiera, sin importar la zona', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /comercios/1': () => json(detalle({ preventista: { id: 9, nombre: 'Pablo Medina' } })),
      'GET /comercios/preventistas': () => json(PREVENTISTAS),
      'PATCH /comercios/1': () => json(detalle({ preventista: { id: 10, nombre: 'Romina Sosa' } })),
    });
    renderizar('/comercios/1');
    const selector = await screen.findByRole('combobox', { name: /Preventista de/ });
    await waitFor(() => expect(selector).toHaveValue('9'));
    await user.selectOptions(selector, '10');
    await waitFor(() => expect(llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/comercios/1')?.cuerpo).toEqual({ preventistaId: 10 }));
  });
});
