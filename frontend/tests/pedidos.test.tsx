import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { CATEGORIAS } from './datos';
import { GALLETITAS, GASEOSA, item, leerCarrito, MI_COMERCIO, paraRepetir, pedidoDetalle, PEDIDOS, pedidoResumen, PRODUCTOS_CATALOGO, sembrarCarrito, YERBA } from './datos-pedidos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_COMERCIO, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length, numero = 1, limite = 15): Pagina<T> => ({ datos, total, pagina: numero, limite });
const USUARIO = PERFIL_COMERCIO.id; // clave del carrito guardado

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_COMERCIO) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /categorias': () => json(CATEGORIAS),
    'GET /catalogo': () => json(pagina(PRODUCTOS_CATALOGO, 3, 1, 24)),
    // La portada del catálogo: una sección por categoría.
    'GET /catalogo/secciones': () =>
      json(
        [...new Set(PRODUCTOS_CATALOGO.map((p) => p.categoriaId))].map((id) => {
          const productos = PRODUCTOS_CATALOGO.filter((p) => p.categoriaId === id);
          return { categoriaId: id, nombre: productos[0]!.categoriaNombre ?? 'Otros productos', total: productos.length, productos };
        }),
      ),
    'GET /catalogo/campanas': () => json([]),
    'GET /catalogo/etiquetas': () => json([]),
    'GET /mi-comercio': () => json(MI_COMERCIO),
    'GET /pedidos': () => json(pagina(PEDIDOS)),
    ...extra,
  });
}
const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined =>
  llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;
const panel = (): HTMLElement => screen.getByRole('complementary', { name: 'Tu pedido' });

describe('armar el pedido desde el catálogo', () => {
  it('el contador de la tarjeta es un solo bloque: tacho/−, número editable y +; con una unidad el − es un tacho', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' }));
    // Hay un contador en la tarjeta y otro en el panel del pedido: se mira el de la tarjeta (el primero).
    const bloque = screen.getAllByRole('group', { name: 'Cantidad de Yerba mate Playadito 1 kg' })[0]!;
    expect(within(bloque).getAllByRole('button')).toHaveLength(2);
    expect(within(bloque).getByRole('textbox', { name: 'Cantidad de Yerba mate Playadito 1 kg' })).toHaveValue('1');
    expect(within(bloque).getByRole('button', { name: 'Quitar Yerba mate Playadito 1 kg del pedido' })).toBeInTheDocument();
    // El número se escribe a mano.
    const campo = within(bloque).getByRole('textbox');
    await user.clear(campo);
    await user.type(campo, '7');
    await user.tab();
    expect(within(screen.getAllByRole('group', { name: 'Cantidad de Yerba mate Playadito 1 kg' })[0]!).getByRole('textbox')).toHaveValue('7');
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$8.470'); // 7 × 1210
    // Con más de una unidad, la izquierda resta; con una, vuelve a ser el tacho.
    await user.click(screen.getAllByRole('button', { name: 'Restar uno a Yerba mate Playadito 1 kg' })[0]!);
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$7.260');
  });

  it('agrega productos, cambia cantidades y los quita; el panel y el menú se actualizan', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo');
    expect(await screen.findByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' })).toBeInTheDocument();
    expect(within(panel()).getByText(/Todavía no agregaste productos/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' }));
    await user.click(screen.getByRole('button', { name: 'Agregar Galletitas Traviata 303 g al pedido' }));
    // La tarjeta pasa a mostrar el contador de cantidad; el menú, "Mi pedido (2)".
    expect(screen.queryByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mi pedido (2)' })).toHaveAttribute('href', '/pedidos/nuevo');
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$2.315');

    // (el primero es el de la tarjeta del catálogo; el panel del pedido tiene el suyo)
    await user.click(screen.getAllByRole('button', { name: 'Sumar uno a Yerba mate Playadito 1 kg' })[0]!);
    await user.click(screen.getAllByRole('button', { name: 'Sumar uno a Yerba mate Playadito 1 kg' })[0]!);
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$4.735'); // 3 × 1210 + 1105

    await user.click(screen.getAllByRole('button', { name: 'Quitar Galletitas Traviata 303 g del pedido' })[0]!);
    expect(screen.getByRole('link', { name: 'Mi pedido (1)' })).toBeInTheDocument();
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$3.630');
  });

  it('en el detalle del producto se escribe la cantidad (lo que no sirve vuelve al valor anterior) y se agrega o actualiza el pedido', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Ver Yerba mate Playadito 1 kg' }));
    let detalle = await screen.findByRole('dialog', { name: 'Yerba mate Playadito 1 kg' });
    // Precio sin impuestos y presentación.
    expect(within(detalle).getByText(/Precio sin impuestos nacionales \$51\.239,67|Precio sin impuestos nacionales \$51\.240/)).toBeInTheDocument();
    const campo = within(detalle).getByRole('textbox', { name: 'Cantidad de Yerba mate Playadito 1 kg' });
    await user.clear(campo);
    await user.type(campo, '12');
    await user.tab();
    expect(campo).toHaveValue('12');
    expect(within(detalle).getByText('$14.520')).toBeInTheDocument(); // 12 × 1210
    await user.clear(campo);
    await user.type(campo, '0');
    await user.tab();
    expect(campo).toHaveValue('12'); // 0 no es válido: se conserva la cantidad anterior
    await user.click(within(detalle).getByRole('button', { name: 'Agregar' }));
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$14.520');

    // Al volver a abrirlo ya está en el pedido: se actualiza la cantidad.
    await user.click(screen.getByRole('button', { name: 'Ver Yerba mate Playadito 1 kg' }));
    detalle = await screen.findByRole('dialog', { name: 'Yerba mate Playadito 1 kg' });
    expect(within(detalle).getByRole('textbox', { name: 'Cantidad de Yerba mate Playadito 1 kg' })).toHaveValue('12');
    await user.click(within(detalle).getByRole('button', { name: 'Sumar uno a Yerba mate Playadito 1 kg' }));
    await user.click(within(detalle).getByRole('button', { name: 'Actualizar pedido' }));
    expect(within(panel()).getByText('Total (IVA incluido)').nextSibling).toHaveTextContent('$15.730'); // 13 × 1210
  });

  it('el carrito se guarda en el navegador y sobrevive a recargar la página', async () => {
    const user = userEvent.setup();
    servidor();
    const primera = renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' }));
    await waitFor(() => expect(leerCarrito(USUARIO)?.items).toHaveLength(1));
    primera.unmount();

    servidor();
    renderizar('/catalogo');
    expect(await screen.findByRole('link', { name: 'Mi pedido (1)' })).toBeInTheDocument();
    expect(within(panel()).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
  });

  it('el carrito es de cada usuario: otra persona en el mismo navegador no ve el ajeno', async () => {
    sembrarCarrito(999, [item(YERBA, 4)]); // carrito de OTRO usuario
    servidor();
    renderizar('/catalogo');
    await screen.findByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' });
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toBeInTheDocument(); // sin "(n)": el suyo está vacío
  });

  it('ignora datos corruptos guardados en el navegador', async () => {
    localStorage.setItem(`marquez.carrito.${USUARIO}`, '{esto no es json');
    servidor();
    renderizar('/catalogo');
    await screen.findByRole('button', { name: 'Agregar Yerba mate Playadito 1 kg al pedido' });
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toBeInTheDocument();
  });

  it('el vendedor ve el catálogo pero no puede armar pedidos desde ahí', async () => {
    servidor({}, { ...PERFIL_VENDEDOR });
    renderizar('/catalogo');
    await screen.findByRole('heading', { name: 'Yerba mate Playadito 1 kg' });
    expect(screen.queryByRole('button', { name: /Agregar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Tu pedido' })).not.toBeInTheDocument();
  });
});

describe('revisar y enviar el pedido', () => {
  it('sin productos muestra que está vacío y ofrece ir al catálogo o repetir el último pedido', async () => {
    servidor();
    renderizar('/pedidos/nuevo');
    expect(await screen.findByText('Tu pedido está vacío')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al catálogo' })).toHaveAttribute('href', '/catalogo');
    expect(screen.getByRole('button', { name: 'Repetir último pedido' })).toBeInTheDocument();
  });

  it('muestra productos, subtotal sin IVA, IVA, total y la fecha de entrega estimada de su zona', async () => {
    sembrarCarrito(USUARIO, [item(YERBA, 3), item(GALLETITAS, 2)]);
    servidor();
    renderizar('/pedidos/nuevo');
    expect(await screen.findByRole('heading', { level: 1, name: 'Revisá tu pedido' })).toBeInTheDocument();

    const lista = screen.getByRole('region', { name: 'Productos del pedido' });
    expect(within(lista).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(within(lista).getByText('$3.630')).toBeInTheDocument();
    expect(within(lista).getByText('$2.210')).toBeInTheDocument();
    expect(within(lista).getByText('Últimas unidades')).toBeInTheDocument();

    const resumen = screen.getByRole('complementary', { name: 'Resumen del pedido' });
    expect(within(resumen).getByText('Subtotal sin IVA').nextSibling).toHaveTextContent('$5.000,00');
    expect(within(resumen).getByText('IVA').nextSibling).toHaveTextContent('$840,00');
    expect(within(resumen).getByText('Total').nextSibling).toHaveTextContent('$5.840,00');
    expect(await within(resumen).findByText(/miércoles 07\/10\/2026/)).toBeInTheDocument();
  });

  it('cambiar o quitar productos actualiza los totales', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 3), item(GALLETITAS, 2)]);
    servidor();
    renderizar('/pedidos/nuevo');
    const resumen = await screen.findByRole('complementary', { name: 'Resumen del pedido' });
    await user.click(screen.getByRole('button', { name: 'Restar uno a Yerba mate Playadito 1 kg' }));
    expect(within(resumen).getByText('Total').nextSibling).toHaveTextContent('$4.630,00');
    await user.click(screen.getByRole('button', { name: 'Quitar Galletitas Traviata 303 g' }));
    // La fila se desliza antes de desaparecer; después el total se actualiza.
    await waitFor(() => expect(within(resumen).getByText('Total').nextSibling).toHaveTextContent('$2.420,00'));
    await waitFor(() => expect(leerCarrito(USUARIO)?.items).toHaveLength(1));
  });

  it('en el pedido final, al llegar a una unidad el − pasa a ser un tacho que saca el producto con una animación', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 2), item(GALLETITAS, 1)]);
    servidor();
    renderizar('/pedidos/nuevo');
    await screen.findByRole('complementary', { name: 'Resumen del pedido' });
    // Con 2 unidades el botón resta; al llegar a 1 pasa a ser el tacho.
    expect(screen.queryByRole('button', { name: 'Quitar Yerba mate Playadito 1 kg del pedido' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restar uno a Yerba mate Playadito 1 kg' }));
    const tacho = await screen.findByRole('button', { name: 'Quitar Yerba mate Playadito 1 kg del pedido' });
    expect(screen.queryByRole('button', { name: 'Restar uno a Yerba mate Playadito 1 kg' })).not.toBeInTheDocument();
    await user.click(tacho);
    // Mientras se anima la fila queda marcada como «saliendo» y recién después se quita.
    expect(tacho.closest('li')).toHaveClass('fila-sale');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Quitar Yerba mate Playadito 1 kg del pedido' })).not.toBeInTheDocument());
    await waitFor(() => expect(leerCarrito(USUARIO)?.items.map((i) => i.productoId)).toEqual([GALLETITAS.id]));
  });

  it('avisa sobre productos sin stock, crédito insuficiente y comercios de solo contado, sin impedir el envío', async () => {
    sembrarCarrito(USUARIO, [item(GASEOSA, 1000)]); // 1000 × 2400 = $2.400.000: supera el crédito disponible
    servidor({ 'GET /mi-comercio': () => json({ ...MI_COMERCIO, cuenta: { ...MI_COMERCIO.cuenta, creditoDisponible: '1200000.00' } }) });
    const { unmount } = renderizar('/pedidos/nuevo');
    expect(await screen.findByText(/Un producto no tiene stock por ahora/)).toBeInTheDocument();
    expect(await screen.findByText(/supera tu crédito disponible/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
    unmount();

    servidor({ 'GET /mi-comercio': () => json({ ...MI_COMERCIO, cuenta: { saldo: '0.00', vencido: '0.00', limiteCredito: '0.00', creditoDisponible: '0.00', excedido: false } }) });
    renderizar('/pedidos/nuevo');
    expect(await screen.findByText('Tu cuenta es de solo contado: este pedido se paga al recibirlo.')).toBeInTheDocument();
  });

  it('un comercio sin zona ve "a coordinar" en lugar de una fecha', async () => {
    sembrarCarrito(USUARIO, [item(YERBA, 1)]);
    servidor({ 'GET /mi-comercio': () => json({ ...MI_COMERCIO, zona: null }) });
    renderizar('/pedidos/nuevo');
    expect(await screen.findByText(/a coordinar con la distribuidora/)).toBeInTheDocument();
  });

  it('envía el pedido con los precios vistos y la clave de idempotencia, vacía el carrito y abre el pedido', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 3), item(GALLETITAS, 2)], 'clave-envio-abc12345');
    const { llamadas } = servidor({
      'POST /pedidos': () => json(pedidoDetalle({ id: 555, numero: 1600 }), 201),
      'GET /pedidos/555': () => json(pedidoDetalle({ id: 555, numero: 1600, estado: 'pendiente' })),
    });
    renderizar('/pedidos/nuevo');
    await user.type(await screen.findByLabelText('Observaciones (opcional)'), '  Entregar por la mañana ');
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido #1600' })).toBeInTheDocument();
    expect(await screen.findByText(/Enviamos tu pedido #1600/)).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/pedidos')?.cuerpo).toEqual({
      lineas: [
        { productoId: 1, cantidad: 3, precioEsperado: '1210.00' },
        { productoId: 2, cantidad: 2, precioEsperado: '1105.00' },
      ],
      observaciones: 'Entregar por la mañana',
      claveIdempotencia: 'clave-envio-abc12345',
    });
    expect(leerCarrito(USUARIO)).toBeNull(); // el carrito se vació
  });

  it('si cambiaron los precios, los actualiza, lo avisa y conserva la misma clave para el reintento', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 3)], 'clave-reintento-12345');
    let intento = 0;
    const { llamadas } = servidor({
      'POST /pedidos': () => {
        intento++;
        return intento === 1
          ? json({ error: { codigo: 'PRECIOS_ACTUALIZADOS', mensaje: 'Cambiaron los precios', detalles: [{ productoId: 1, nombre: 'Yerba mate Playadito 1 kg', precioAnterior: '1210.00', precioActual: '1300.00' }] } }, 409)
          : json(pedidoDetalle({ id: 556, numero: 1601, estado: 'pendiente' }), 201);
      },
      'GET /pedidos/556': () => json(pedidoDetalle({ id: 556, numero: 1601, estado: 'pendiente' })),
    });
    renderizar('/pedidos/nuevo');
    await user.click(await screen.findByRole('button', { name: 'Enviar pedido' }));

    expect(await screen.findByText(/Cambiaron algunos precios/)).toBeInTheDocument();
    expect(screen.getByText('Yerba mate Playadito 1 kg: de $1.210 a $1.300')).toBeInTheDocument();
    const resumen = screen.getByRole('complementary', { name: 'Resumen del pedido' });
    expect(within(resumen).getByText('Total').nextSibling).toHaveTextContent('$3.900,00'); // 3 × 1300
    expect(leerCarrito(USUARIO)?.items[0]?.precio).toBe('1300.00');

    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido #1601' })).toBeInTheDocument();
    const posts = llamadas.filter((l) => l.metodo === 'POST' && l.ruta === '/pedidos');
    expect(posts).toHaveLength(2);
    expect((posts[1]!.cuerpo as { claveIdempotencia: string }).claveIdempotencia).toBe('clave-reintento-12345');
    expect((posts[1]!.cuerpo as { lineas: { precioEsperado: string }[] }).lineas[0]!.precioEsperado).toBe('1300.00');
  });

  it('si un producto ya no está en el catálogo, lo saca del pedido y avisa', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 1), item(GALLETITAS, 1)]);
    servidor({ 'POST /pedidos': () => json({ error: { codigo: 'PRODUCTOS_NO_DISPONIBLES', mensaje: 'x', detalles: [{ productoId: 2, nombre: 'Galletitas Traviata 303 g', motivo: 'inactivo' }] } }, 409) });
    renderizar('/pedidos/nuevo');
    await user.click(await screen.findByRole('button', { name: 'Enviar pedido' }));
    expect(await screen.findByText(/ya no están en el catálogo/)).toBeInTheDocument();
    const lista = screen.getByRole('region', { name: 'Productos del pedido' });
    expect(within(lista).queryByText('Galletitas Traviata 303 g')).not.toBeInTheDocument();
    expect(within(lista).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
  });

  it('si falla la conexión, no se pierde nada: el carrito queda y se puede reintentar', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(YERBA, 2)]);
    servidor({
      'POST /pedidos': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderizar('/pedidos/nuevo');
    await user.click(await screen.findByRole('button', { name: 'Enviar pedido' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor');
    expect(leerCarrito(USUARIO)?.items).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
  });

  it('solo los comercios acceden a esta pantalla', async () => {
    servidor({}, { ...PERFIL_VENDEDOR });
    renderizar('/pedidos/nuevo');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });
});

describe('mis pedidos', () => {
  it('se abre en «Todos» (con las pestañas Todos, En curso, Entregados y Cancelados, «Todos» a la izquierda), con lo en curso arriba, fecha de entrega, estado en color y total', async () => {
    const { llamadas } = servidor();
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis pedidos' })).toBeInTheDocument();
    const pestanas = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(pestanas).toEqual(['Todos', 'En curso', 'Entregados', 'Cancelados']);
    expect(screen.getByRole('tab', { name: 'Todos', selected: true })).toBeInTheDocument();
    const tabla = await screen.findByRole('table', { name: 'Pedidos' });
    await within(tabla).findByText('Pedido #1545');
    expect(ultimaConsulta(llamadas, '/pedidos')?.estado).toBeUndefined();
    // Los títulos separan lo que está en curso de lo anterior.
    expect(within(tabla).getByText('En curso')).toBeInTheDocument();
    expect(within(tabla).getByText('Anteriores')).toBeInTheDocument();

    const filas = within(tabla).getAllByRole('row').slice(1);
    const primero = within(filas[0]!);
    expect(primero.getByText('OCT')).toBeInTheDocument(); // chip de fecha: mes…
    expect(primero.getByText('7')).toBeInTheDocument(); // …y día
    expect(primero.getByText('Confirmado')).toHaveClass('text-acento');
    expect(primero.getByText('$5.840')).toBeInTheDocument();
    expect(primero.getByText('05/10/2026 · 2 productos')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Pendiente de confirmación')).toHaveClass('text-aviso');
    expect(within(filas[2]!).getByText('Entregado')).toHaveClass('text-exito');
    // Un pedido cancelado no muestra fecha de entrega.
    expect(within(filas[3]!).getByText('Cancelado')).toBeInTheDocument();
    expect(within(filas[3]!).getByText('Fecha de entrega a coordinar')).toBeInTheDocument();
  });

  it('al volver de un pedido, Mis pedidos queda en la pestaña que estaba', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/101': () => json(pedidoDetalle({ estado: 'entregado' })) });
    renderizar('/pedidos');
    await screen.findByRole('table', { name: 'Pedidos' });
    await user.click(screen.getByRole('tab', { name: 'Entregados' }));
    await user.click(await screen.findByRole('link', { name: 'Ver el pedido #1545' }));
    await user.click(await screen.findByRole('link', { name: 'Volver a Mis pedidos' }));
    expect(await screen.findByRole('tab', { name: 'Entregados', selected: true })).toBeInTheDocument();
  });

  it('cambia de pestaña (en curso, entregados, cancelados, todos) pidiendo los estados que corresponden', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/pedidos');
    await screen.findByRole('table', { name: 'Pedidos' });
    await user.click(screen.getByRole('tab', { name: 'En curso' }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/pedidos')?.estado).toBe('pendiente,revisar,confirmado,preparado'));
    await user.click(screen.getByRole('tab', { name: 'Entregados' }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/pedidos')?.estado).toBe('entregado'));
    await user.click(screen.getByRole('tab', { name: 'Cancelados' }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/pedidos')?.estado).toBe('cancelado'));
    await user.click(screen.getByRole('tab', { name: 'Todos' }));
    expect(screen.getByRole('tab', { name: 'Todos' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Cancelados' })).toHaveAttribute('aria-selected', 'false');
  });

  it('abre el detalle con un clic y muestra mensajes cuando no hay pedidos o falla la carga', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/101': () => json(pedidoDetalle()) });
    const { unmount } = renderizar('/pedidos');
    await user.click(await screen.findByRole('link', { name: 'Ver el pedido #1545' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido #1545' })).toBeInTheDocument();
    unmount();

    servidor({ 'GET /pedidos': () => json(pagina([])) });
    const vacio = renderizar('/pedidos');
    expect(await screen.findByText('No hay pedidos para mostrar')).toBeInTheDocument();
    vacio.unmount();

    servidor({ 'GET /pedidos': () => errorApi(500, 'ERROR_INTERNO') });
    renderizar('/pedidos');
    expect(await screen.findByText(/No se pudieron cargar tus pedidos/)).toBeInTheDocument();
  });
});

describe('detalle del pedido', () => {
  it('muestra productos con su precio de aquel momento, totales, entrega e historial', async () => {
    servidor({ 'GET /pedidos/101': () => json(pedidoDetalle()) });
    renderizar('/pedidos/101');
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido #1545' })).toBeInTheDocument();
    expect(screen.getByText('Está confirmado y lo estamos por preparar.')).toBeInTheDocument();

    const productos = screen.getByRole('region', { name: 'Productos del pedido' });
    expect(within(productos).getByText('3 × Caja x 10 · $1.210 c/u')).toBeInTheDocument();
    expect(within(productos).getByText('$3.630')).toBeInTheDocument();
    expect(within(productos).getByText('Total').nextSibling).toHaveTextContent('$5.840,00');

    const entrega = screen.getByRole('region', { name: 'Entrega' });
    expect(within(entrega).getByText('miércoles 07/10/2026')).toBeInTheDocument();
    expect(within(entrega).getByText('Fecha estimada')).toBeInTheDocument();
    expect(within(entrega).getByText(/Dejar con el encargado/)).toBeInTheDocument();

    const historial = screen.getByRole('region', { name: 'Historial' });
    expect(within(historial).getByText('Pendiente de confirmación')).toBeInTheDocument();
    expect(within(historial).getByText('Confirmado')).toBeInTheDocument();
    expect(within(historial).getByText(/Martín Rojas/)).toBeInTheDocument();
    // Ya está confirmado: no se puede cancelar desde acá.
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).not.toBeInTheDocument();
  });

  describe('seguimiento de la entrega', () => {
    const preparado = () => json(pedidoDetalle({ estado: 'preparado', puedeCancelar: false }));
    const seguimiento = (cuerpo: object) => ({ 'GET /pedidos/101': preparado, 'GET /reparto/pedido/101': () => json(cuerpo) });

    it('en camino: el camioncito avisa cuántas paradas faltan antes, sin nombrar a otros comercios', async () => {
      servidor(seguimiento({ situacion: 'en_camino', entregadas: 1, paradasAntes: 3, motivo: null }));
      renderizar('/pedidos/101');
      const region = await screen.findByRole('region', { name: 'Seguimiento de la entrega' });
      expect(within(region).getByText('Tu pedido está en camino')).toBeInTheDocument();
      expect(within(region).getByText('Faltan 3 paradas antes de la tuya.')).toBeInTheDocument();
      expect(within(region).getByRole('img', { name: '1 de 4 paradas anteriores entregadas' })).toBeInTheDocument();
    });

    it('si es la próxima, lo dice', async () => {
      servidor(seguimiento({ situacion: 'proximo', entregadas: 2, paradasAntes: 0, motivo: null }));
      renderizar('/pedidos/101');
      const region = await screen.findByRole('region', { name: 'Seguimiento de la entrega' });
      expect(within(region).getByText('Sos la próxima entrega')).toBeInTheDocument();
    });

    it('en pausa, el apartado se pone en aviso y lo explica', async () => {
      servidor(seguimiento({ situacion: 'en_pausa', entregadas: 1, paradasAntes: 1, motivo: null }));
      renderizar('/pedidos/101');
      const region = await screen.findByRole('region', { name: 'Seguimiento de la entrega' });
      expect(within(region).getByText('El reparto está en pausa')).toBeInTheDocument();
      expect(within(region).getByText(/retoma en breve/)).toBeInTheDocument();
      expect(region.className).toContain('bg-aviso-fondo');
    });

    it('si el pedido no sale, muestra por qué', async () => {
      servidor(seguimiento({ situacion: 'no_sale', entregadas: 0, paradasAntes: 0, motivo: 'El reparto se detuvo.' }));
      renderizar('/pedidos/101');
      const region = await screen.findByRole('region', { name: 'Seguimiento de la entrega' });
      expect(within(region).getByText('Tu pedido no sale por ahora')).toBeInTheDocument();
      expect(within(region).getByText(/El reparto se detuvo. Te avisamos cuando salga./)).toBeInTheDocument();
    });

    it('antes de salir a reparto no hay seguimiento', async () => {
      servidor(seguimiento({ situacion: 'sin_reparto', entregadas: 0, paradasAntes: 0, motivo: null }));
      renderizar('/pedidos/101');
      await screen.findByText('Pedido #' + pedidoDetalle().numero);
      expect(screen.queryByRole('region', { name: 'Seguimiento de la entrega' })).not.toBeInTheDocument();
    });
  });

  it('explica por qué un pedido está en revisión', async () => {
    servidor({
      'GET /pedidos/101': () => json(pedidoDetalle({ estado: 'revisar', puedeCancelar: true, incidencias: [{ id: 1, lineaId: null, cantidadFaltante: 6, motivo: 'sin_stock', detalle: 'Stock insuficiente de Coca-Cola 2,25 L: pidió 10 y hay 4.', resuelta: false, creadoEn: '2026-10-05T16:00:00Z' }, { id: 2, lineaId: null, cantidadFaltante: null, motivo: 'precio_desactualizado', detalle: 'Ya resuelta', resuelta: true, creadoEn: '2026-10-05T16:00:00Z' }] })),
    });
    renderizar('/pedidos/101');
    expect(await screen.findByText('Estamos revisando tu pedido por:')).toBeInTheDocument();
    expect(screen.getByText('Stock insuficiente de Coca-Cola 2,25 L: pidió 10 y hay 4.')).toBeInTheDocument();
    expect(screen.queryByText('Ya resuelta')).not.toBeInTheDocument(); // las resueltas no se muestran como pendientes
  });

  it('cancela un pedido pendiente con un motivo y muestra el nuevo estado', async () => {
    const user = userEvent.setup();
    let estado: 'pendiente' | 'cancelado' = 'pendiente';
    const { llamadas } = servidor({
      'GET /pedidos/100': () => json(pedidoDetalle({ id: 100, numero: 1541, estado, puedeCancelar: estado === 'pendiente' })),
      'POST /pedidos/100/cancelar': () => {
        estado = 'cancelado';
        return json(pedidoDetalle({ id: 100, estado: 'cancelado' }));
      },
    });
    renderizar('/pedidos/100');
    await user.click(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Cancelar el pedido?' });
    await user.type(within(dialogo).getByLabelText('Motivo (opcional)'), 'Me equivoqué de producto');
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, cancelar pedido' }));

    await waitFor(() => expect(screen.getByText('Este pedido fue cancelado.')).toBeInTheDocument());
    expect(llamadas.find((l) => l.ruta === '/pedidos/100/cancelar')?.cuerpo).toEqual({ motivo: 'Me equivoqué de producto' });
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).not.toBeInTheDocument();
  });

  it('si el servidor no deja cancelar (ya lo confirmaron), muestra el motivo', async () => {
    const user = userEvent.setup();
    servidor({
      'GET /pedidos/100': () => json(pedidoDetalle({ id: 100, estado: 'pendiente', puedeCancelar: true })),
      'POST /pedidos/100/cancelar': () => errorApi(409, 'TRANSICION_NO_PERMITIDA', 'El pedido ya fue confirmado y no se puede cancelar desde acá. Comunicate con la distribuidora.'),
    });
    renderizar('/pedidos/100');
    await user.click(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, cancelar pedido' }));
    expect(await screen.findByText(/ya fue confirmado y no se puede cancelar/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un pedido inexistente o ajeno muestra un mensaje', async () => {
    servidor({ 'GET /pedidos/999': () => errorApi(404, 'NO_ENCONTRADO', 'El pedido no existe') });
    renderizar('/pedidos/999');
    expect(await screen.findByRole('heading', { name: 'No encontramos ese pedido' })).toBeInTheDocument();
  });
});

describe('repetir un pedido', () => {
  it('carga el último pedido con los precios de hoy y lleva a revisarlo', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/ultimo/repetir': () => json(paraRepetir({ omitidos: ['Producto retirado'] })) });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Repetir último pedido' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Revisá tu pedido' })).toBeInTheDocument();
    expect(screen.getByText(/Cargamos el pedido #1545 con los precios de hoy/)).toBeInTheDocument();
    expect(screen.getByText(/Ya no están en el catálogo: Producto retirado/)).toBeInTheDocument();
    const resumen = screen.getByRole('complementary', { name: 'Resumen del pedido' });
    expect(within(resumen).getByText('Total').nextSibling).toHaveTextContent('$6.110,00'); // 3 × 1300 (precio actual) + 2 × 1105
    expect(leerCarrito(USUARIO)?.items.map((i) => [i.productoId, i.cantidad])).toEqual([[1, 3], [2, 2]]);
  });

  it('si ya hay un pedido armado, pide confirmación antes de reemplazarlo', async () => {
    const user = userEvent.setup();
    sembrarCarrito(USUARIO, [item(GASEOSA, 7)]);
    const { llamadas } = servidor({ 'GET /pedidos/ultimo/repetir': () => json(paraRepetir()) });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Repetir último pedido' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Reemplazar tu pedido actual?' });
    expect(llamadas.some((l) => l.ruta === '/pedidos/ultimo/repetir')).toBe(false);
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, reemplazar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Revisá tu pedido' })).toBeInTheDocument();
    expect(leerCarrito(USUARIO)?.items.map((i) => i.productoId)).toEqual([1, 2]);
  });

  it('desde el detalle se repite ese pedido en particular', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'GET /pedidos/98': () => json(pedidoDetalle({ id: 98, numero: 1522, estado: 'entregado' })), 'GET /pedidos/98/repetir': () => json(paraRepetir({ pedido: { id: 98, numero: 1522, creadoEn: '2026-09-28T12:00:00Z' } })) });
    renderizar('/pedidos/98');
    await user.click(await screen.findByRole('button', { name: 'Repetir este pedido' }));
    expect(await screen.findByText(/Cargamos el pedido #1522/)).toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/pedidos/98/repetir')).toBe(true);
  });

  it('avisa cuando no hay pedido para repetir o cuando ya no queda ningún producto disponible', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos/ultimo/repetir': () => json({ pedido: null, lineas: [], omitidos: [] }) });
    const { unmount } = renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Repetir último pedido' }));
    expect(await screen.findByText('Todavía no hiciste ningún pedido para repetir.')).toBeInTheDocument();
    unmount();

    servidor({ 'GET /pedidos/ultimo/repetir': () => json(paraRepetir({ lineas: [], omitidos: ['Uno', 'Dos'] })) });
    renderizar('/pedidos');
    await user.click(await screen.findByRole('button', { name: 'Repetir último pedido' }));
    expect(await screen.findByText(/Ninguno de los productos de ese pedido está disponible/)).toBeInTheDocument();
  });
});

describe('inicio del comercio', () => {
  it('muestra el último pedido, los recientes y deja repetirlo con un clic', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos': () => json(pagina(PEDIDOS.slice(0, 3))), 'GET /pedidos/ultimo/repetir': () => json(paraRepetir()) });
    renderizar('/');
    expect(await screen.findByText('Tu último pedido')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Pedido #1545 · \$5\.840/ })).toBeInTheDocument();
    const recientes = await screen.findByRole('region', { name: 'Pedidos recientes' });
    expect(within(recientes).getAllByRole('listitem')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Repetir último pedido' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Revisá tu pedido' })).toBeInTheDocument();
  });

  it('sin pedidos invita a hacer el primero', async () => {
    servidor({ 'GET /pedidos': () => json(pagina([])) });
    renderizar('/');
    expect(await screen.findByText('Tu primer pedido')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al catálogo' })).toBeInTheDocument();
    expect(pedidoResumen().numero).toBe(1545); // (usa el helper para que el import sea útil si cambian los datos)
  });
});
