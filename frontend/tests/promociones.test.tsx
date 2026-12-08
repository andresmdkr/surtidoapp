import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import type { Promocion } from '../src/api/promociones';
import { hoyArgentina } from '../src/utilidades/dias';
import { CATEGORIAS, PRODUCTOS, productoCatalogo } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, rutasConSesion, sinContenido, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length): Pagina<T> => ({ datos, total, pagina: 1, limite: 20 });
const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined => llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;

const EN_OFERTA = productoCatalogo({ id: 7, nombre: 'Coca-Cola 2,25 L', precio: '20000.00', precioNormal: '25000.00', ofertaHasta: '2030-05-20', unidadVenta: 'pack', unidadesPorBulto: 6 });
const NORMAL = productoCatalogo({ id: 8, nombre: 'Leche larga vida 1 L', precio: '22000.00' });

function promocion(extra: Partial<Promocion> = {}): Promocion {
  return {
    id: 1,
    productoId: 7,
    producto: { nombre: 'Coca-Cola 2,25 L', codigo: 'COC-225', imagenUrl: null, unidadVenta: 'pack', unidadesPorBulto: 6 },
    precioNormal: '25000.00',
    precioPromocional: '20000.00',
    descuento: 20,
    desde: '2030-05-14',
    hasta: '2030-05-20',
    activa: true,
    estado: 'vigente',
    lote: null,
    titulo: null,
    imagenUrl: null,
    ...extra,
  };
}

describe('ofertas para el comercio', () => {
  const CAMPANA = { clave: 'l:abc', titulo: 'Semana de las gaseosas', imagenUrl: null, descuentoMin: 20, descuentoMax: 20, hasta: '2030-05-20', cantidadProductos: 1, fotos: [] };
  const servidorComercio = (extra: Parameters<typeof instalarServidorFalso>[0] = {}) =>
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_COMERCIO),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /catalogo': (_c, _h, consulta) => json(pagina(consulta.get('ofertas') === 'true' ? [EN_OFERTA] : [EN_OFERTA, NORMAL])),
      'GET /catalogo/secciones': () => json([{ categoriaId: 2, nombre: 'Bebidas', total: 2, productos: [EN_OFERTA, NORMAL] }]),
      'GET /catalogo/campanas': () => json([CAMPANA]),
      'GET /catalogo/etiquetas': () => json([]),
      ...extra,
    });

  it('en el catálogo, el producto en oferta muestra el precio normal tachado, el de oferta y el descuento', async () => {
    servidorComercio();
    renderizar('/catalogo');
    const tarjetas = within(await screen.findByRole('region', { name: 'Bebidas' })).getAllByRole('listitem');
    const oferta = within(tarjetas[0]!);
    expect(oferta.getByRole('heading', { name: 'Coca-Cola 2,25 L' })).toBeInTheDocument();
    expect(oferta.getByLabelText('Precio normal $25.000')).toBeInTheDocument();
    expect(oferta.getByText('$20.000')).toBeInTheDocument();
    expect(oferta.getByText('20% DTO')).toBeInTheDocument();
    // Un producto sin oferta no muestra nada de eso.
    const normal = within(tarjetas[1]!);
    expect(normal.getByText('$22.000')).toBeInTheDocument();
    expect(normal.queryByText(/DTO/)).not.toBeInTheDocument();
    expect(normal.queryByLabelText(/Precio normal/)).not.toBeInTheDocument();
  });

  it('agregar un producto en oferta lo suma al pedido con el precio de oferta', async () => {
    const user = userEvent.setup();
    servidorComercio();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Agregar Coca-Cola 2,25 L al pedido' }));
    const panel = await screen.findByRole('complementary', { name: 'Tu pedido' });
    expect(within(panel).getByText(/\$20\.000 c\/u/)).toBeInTheDocument();
  });

  it('el botón «Promociones» del catálogo deja solo los productos en oferta y se puede volver a ver todo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    renderizar('/catalogo');
    const boton = await screen.findByRole('button', { name: 'Promociones' });
    expect(boton).toHaveAttribute('aria-pressed', 'false');
    await user.click(boton);
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.ofertas).toBe('true'));
    const ofertas = await screen.findByRole('region', { name: 'Ofertas' });
    expect(await within(ofertas).findAllByRole('heading', { level: 3 })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Promociones', pressed: true }));
    expect(await screen.findByRole('region', { name: 'Bebidas' })).toBeInTheDocument();
  });

  it('la sección «Ofertas» del menú abre el catálogo ya filtrado, y si no hay ofertas lo explica', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    const { unmount } = renderizar('/ofertas');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.ofertas).toBe('true'));
    expect(await within(await screen.findByRole('region', { name: 'Ofertas' })).findAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Promociones', pressed: true })).toBeInTheDocument();
    // Apagar el filtro vuelve a mostrar todo.
    await user.click(screen.getByRole('button', { name: 'Promociones', pressed: true }));
    expect(await screen.findByRole('region', { name: 'Bebidas' })).toBeInTheDocument();
    unmount();

    servidorComercio({ 'GET /catalogo': () => json(pagina([])) });
    renderizar('/ofertas');
    expect(await screen.findByText('No hay ofertas por ahora')).toBeInTheDocument();
  });

  it('el menú del comercio tiene «Ofertas» y el del administrador, «Promociones»', async () => {
    servidorComercio();
    const { unmount } = renderizar('/');
    expect((await screen.findAllByRole('link', { name: /Ofertas/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Promociones' })).not.toBeInTheDocument();
    unmount();

    instalarServidorFalso({ ...rutasConSesion(PERFIL_ADMIN), 'GET /stock/alertas': () => json({ datos: [], total: 0 }), 'GET /pedidos/contadores': () => json({}) });
    renderizar('/');
    expect((await screen.findAllByRole('link', { name: 'Promociones' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Ofertas' })).not.toBeInTheDocument();
  });

  it('el inicio del comercio muestra las promociones con su descuento y lleva a sus productos', async () => {
    const user = userEvent.setup();
    servidorComercio({ 'GET /pedidos': () => json(pagina([])) });
    renderizar('/');
    const seccion = await screen.findByRole('region', { name: 'Promociones' });
    const tarjeta = within(seccion).getByRole('link', { name: 'Promoción: Semana de las gaseosas' });
    expect(within(tarjeta).getByText('−20%')).toBeInTheDocument();
    expect(within(seccion).getByRole('link', { name: 'Ver todas →' })).toHaveAttribute('href', '/ofertas');
    await user.click(tarjeta);
    expect(await screen.findByRole('region', { name: 'Semana de las gaseosas' })).toBeInTheDocument();
  });

  it('la promoción con afiche lo muestra en el inicio', async () => {
    servidorComercio({ 'GET /pedidos': () => json(pagina([])), 'GET /catalogo/campanas': () => json([{ ...CAMPANA, imagenUrl: '/uploads/promociones/afiche.jpg' }]) });
    renderizar('/');
    const tarjeta = await screen.findByRole('link', { name: 'Promoción: Semana de las gaseosas' });
    expect(tarjeta.querySelector('img[src="/uploads/promociones/afiche.jpg"]')).not.toBeNull();
  });

  it('sin promociones, el inicio no muestra el apartado', async () => {
    servidorComercio({ 'GET /pedidos': () => json(pagina([])), 'GET /catalogo/campanas': () => json([]) });
    renderizar('/');
    await screen.findByText('Tu primer pedido');
    expect(screen.queryByRole('region', { name: 'Promociones' })).not.toBeInTheDocument();
  });
});

describe('administración de promociones', () => {
  const MANANA = '2030-06-01';
  const servidorAdmin = (promociones: Promocion[], extra: Parameters<typeof instalarServidorFalso>[0] = {}) =>
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /promociones': () => json(promociones),
      'GET /productos': () => json(pagina(PRODUCTOS)),
      ...extra,
    });
  const LISTA = [
    promocion(),
    promocion({ id: 2, productoId: 8, producto: { nombre: 'Yerba Playadito', codigo: null, imagenUrl: null, unidadVenta: 'caja', unidadesPorBulto: 10 }, desde: MANANA, hasta: '2030-06-10', estado: 'programada' }),
    promocion({ id: 3, estado: 'pausada', activa: false }),
    promocion({ id: 4, estado: 'vencida', hasta: '2020-01-01', desde: '2019-12-01' }),
  ];

  it('lista las ofertas por pestañas, con precio normal, de oferta, descuento y fechas', async () => {
    const user = userEvent.setup();
    servidorAdmin(LISTA);
    renderizar('/promociones');
    expect(await screen.findByRole('heading', { level: 1, name: 'Promociones' })).toBeInTheDocument();
    const lista = await screen.findByRole('list', { name: 'Promociones' });
    const vigente = within(within(lista).getAllByRole('listitem')[0]!);
    expect(vigente.getByText('Coca-Cola 2,25 L')).toBeInTheDocument();
    expect(vigente.getByText('$25.000')).toBeInTheDocument();
    expect(vigente.getByText('$20.000')).toBeInTheDocument();
    expect(vigente.getByLabelText('20 por ciento de descuento')).toBeInTheDocument();
    expect(vigente.getByText('Vigente')).toBeInTheDocument();
    expect(vigente.getByText('Del 14/05/2030 al 20/05/2030')).toBeInTheDocument();
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1); // solo vigentes al abrir

    await user.click(screen.getByRole('tab', { name: /Programadas/ }));
    expect(within(await screen.findByRole('list', { name: 'Promociones' })).getByText('Yerba Playadito')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Pausadas/ }));
    expect(within(screen.getByRole('list', { name: 'Promociones' })).getByText('Pausada')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Terminadas/ }));
    expect(within(screen.getByRole('list', { name: 'Promociones' })).getByText('Terminó')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Todas/ }));
    expect(within(screen.getByRole('list', { name: 'Promociones' })).getAllByRole('listitem')).toHaveLength(4);
  });

  it('sin promociones invita a crear la primera', async () => {
    servidorAdmin([]);
    renderizar('/promociones');
    expect(await screen.findByText('Todavía no hay promociones')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear la primera' })).toBeInTheDocument();
  });

  it('edita el precio y las fechas de una oferta (el producto no se cambia)', async () => {
    const user = userEvent.setup();
    const api = servidorAdmin(LISTA, { 'PATCH /promociones/1': () => json(promocion({ precioPromocional: '19000.00', descuento: 24 })) });
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Editar la oferta de Coca-Cola 2,25 L' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar oferta' });
    expect(within(dialogo).queryByRole('combobox', { name: 'Producto' })).not.toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Precio de oferta')).toHaveValue('20000');
    expect(within(dialogo).getByLabelText('o descuento (%)')).toHaveValue('20');
    const precio = within(dialogo).getByLabelText('Precio de oferta');
    await user.clear(precio);
    await user.type(precio, '19000');
    expect(within(dialogo).getByLabelText('o descuento (%)')).toHaveValue('24');
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toEqual({ precioPromocional: '19000.00', desde: '2030-05-14', hasta: '2030-05-20' }));
    expect(await screen.findByText(/Guardamos los cambios de la oferta de Coca-Cola/)).toBeInTheDocument();
  });

  it('pausa una oferta vigente y activa una pausada', async () => {
    const user = userEvent.setup();
    const api = servidorAdmin(LISTA, { 'PATCH /promociones/1': () => json(promocion({ activa: false, estado: 'pausada' })), 'PATCH /promociones/3': () => json(promocion({ id: 3, activa: true })) });
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Pausar la oferta de Coca-Cola 2,25 L' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/promociones/1')?.cuerpo).toEqual({ activa: false }));
    expect(await screen.findByText(/Pausamos la oferta de Coca-Cola/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Pausadas/ }));
    await user.click(await screen.findByRole('button', { name: 'Activar la oferta de Coca-Cola 2,25 L' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/promociones/3')?.cuerpo).toEqual({ activa: true }));
  });

  it('solo una oferta programada se puede borrar, y pide confirmación', async () => {
    const user = userEvent.setup();
    const api = servidorAdmin(LISTA, { 'DELETE /promociones/2': () => sinContenido() });
    renderizar('/promociones');
    expect(await screen.findByRole('button', { name: 'Pausar la oferta de Coca-Cola 2,25 L' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Borrar/ })).not.toBeInTheDocument(); // la vigente no se borra
    await user.click(screen.getByRole('tab', { name: /Programadas/ }));
    await user.click(await screen.findByRole('button', { name: 'Borrar la oferta de Yerba Playadito' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Borrar esta oferta?' });
    await user.click(within(dialogo).getByRole('button', { name: 'No, dejarla' }));
    expect(api.llamadas.some((l) => l.metodo === 'DELETE')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Borrar la oferta de Yerba Playadito' }));
    await user.click(within(await screen.findByRole('dialog', { name: '¿Borrar esta oferta?' })).getByRole('button', { name: 'Sí, borrarla' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/promociones/2')).toBe(true));
  });

  it('el comercio no tiene acceso a la administración de promociones', async () => {
    instalarServidorFalso({ ...rutasConSesion(PERFIL_COMERCIO), 'GET /catalogo': () => json(pagina([])), 'GET /pedidos': () => json(pagina([])) });
    renderizar('/promociones');
    expect(screen.queryByRole('heading', { level: 1, name: 'Promociones' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.body).not.toHaveTextContent('Nueva promoción'));
  });
});

describe('promociones de varios productos y editor de promociones', () => {
  const COCA = PRODUCTOS[1]!; // Coca-Cola 2,25 L · $24.000
  const COCA_ZERO = { ...COCA, id: 20, nombre: 'Coca-Cola Sin Azúcar 2,25 L', precio: '24000.00' };
  const SPRITE = { ...COCA, id: 21, nombre: 'Sprite 2,25 L', precio: '22500.00' };
  const YERBA = PRODUCTOS[0]!;
  const BASE = (extra: Parameters<typeof instalarServidorFalso>[0] = {}) =>
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /promociones': () => json([]),
      'GET /etiquetas': () => json([]),
      'GET /productos': (_c, _h, consulta) => {
        const buscar = (consulta.get('buscar') ?? '').toLowerCase();
        const categoria = consulta.get('categoriaId');
        const todos = [YERBA, COCA, COCA_ZERO, SPRITE];
        return json(pagina(todos.filter((p) => (!buscar || p.nombre.toLowerCase().includes(buscar)) && (!categoria || String(p.categoriaId) === categoria))));
      },
      ...extra,
    });
  const lotePromos = (extra: Partial<Promocion> = {}): Promocion[] => [
    promocion({ id: 11, productoId: 2, lote: 'abc-lote', titulo: 'Semana Coca-Cola', precioNormal: '24000.00', precioPromocional: '20400.00', descuento: 15, ...extra }),
    promocion({ id: 12, productoId: 20, producto: { nombre: 'Coca-Cola Sin Azúcar 2,25 L', codigo: null, imagenUrl: null, unidadVenta: 'pack', unidadesPorBulto: 6 }, lote: 'abc-lote', titulo: 'Semana Coca-Cola', precioNormal: '24000.00', precioPromocional: '20400.00', descuento: 15, ...extra }),
  ];

  const elegir = async (user: ReturnType<typeof userEvent.setup>, nombre: string): Promise<void> => {
    await user.click(await screen.findByRole('checkbox', { name: `Elegir ${nombre}` }));
  };
  const abrirEditor = async (): Promise<void> => {
    renderizar('/promociones/nueva');
    await screen.findByRole('heading', { level: 1, name: 'Nueva promoción' });
  };
  const revisar = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
    await user.click(screen.getByText('Ver y revisar'));
    return screen.getByRole('list', { name: 'Productos elegidos' });
  };

  it('«Nueva promoción» de la lista lleva a la pantalla para armarla', async () => {
    const user = userEvent.setup();
    BASE();
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Crear la primera' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Nueva promoción' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '¿Qué productos entran?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Promociones' })).toBeInTheDocument();
  });

  it('con un solo producto el precio y el porcentaje se calculan entre sí, y se crea una oferta suelta', async () => {
    const user = userEvent.setup();
    const api = BASE({ 'POST /promociones': () => json(promocion({ id: 9, productoId: YERBA.id }), 201) });
    await abrirEditor();
    await elegir(user, YERBA.nombre);
    const normal = Number(YERBA.precio);

    // El porcentaje calcula el precio…
    await user.type(screen.getByLabelText('Descuento (%)'), '10');
    expect(screen.getByLabelText('o precio de oferta')).toHaveValue(String(Number((normal * 0.9).toFixed(2))).replace('.', ','));
    // …y el precio calcula el porcentaje.
    const precio = screen.getByLabelText('o precio de oferta');
    await user.clear(precio);
    await user.type(precio, String(normal * 0.75));
    expect(screen.getByLabelText('Descuento (%)')).toHaveValue('25');
    expect(screen.getByText('1 producto · −25%')).toBeInTheDocument();

    expect(screen.getByLabelText('Desde')).toHaveValue(hoyArgentina());
    const hasta = screen.getByLabelText('Hasta (inclusive)');
    await user.clear(hasta);
    await user.type(hasta, '2099-12-31');
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/promociones')?.cuerpo).toMatchObject({ productoId: YERBA.id, desde: hoyArgentina(), hasta: '2099-12-31' }));
    expect(String((api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/promociones')?.cuerpo as { precioPromocional: string }).precioPromocional)).toMatch(/^46500(\.00)?$/);
    expect(await screen.findByText(/Listo: Coca-Cola 2,25 L en oferta/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Promociones' })).toBeInTheDocument();
    // La lista se vuelve a pedir, para que ya aparezca la nueva.
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'GET' && l.ruta === '/promociones').length).toBeGreaterThan(0));
  });

  it('cada fecha tiene un atajo «Hoy» (el calendario del navegador no siempre lo ofrece)', async () => {
    const user = userEvent.setup();
    BASE();
    await abrirEditor();
    const desde = screen.getByLabelText('Desde');
    await user.clear(desde);
    await user.type(desde, '2099-01-01');
    expect(desde).toHaveValue('2099-01-01');
    await user.click(screen.getByRole('button', { name: 'Poner hoy en «Desde»' }));
    expect(desde).toHaveValue(hoyArgentina());
    await user.click(screen.getByRole('button', { name: 'Poner hoy en «Hasta (inclusive)»' }));
    expect(screen.getByLabelText('Hasta (inclusive)')).toHaveValue(hoyArgentina());
  });

  it('la duración elegida queda resaltada y cambia al tocar otra o al cambiar las fechas', async () => {
    const user = userEvent.setup();
    BASE();
    await abrirEditor();
    const duracion = within(screen.getByRole('group', { name: 'Duración' }));
    expect(duracion.getByRole('button', { name: '1 semana' })).toHaveAttribute('aria-pressed', 'true');
    expect(duracion.getByRole('button', { name: '15 días' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(duracion.getByRole('button', { name: '30 días' }));
    expect(duracion.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'true');
    expect(duracion.getByRole('button', { name: '1 semana' })).toHaveAttribute('aria-pressed', 'false');
    // Si se escribe otra fecha a mano, ninguna queda marcada.
    const hasta = screen.getByLabelText('Hasta (inclusive)');
    await user.clear(hasta);
    await user.type(hasta, '2099-01-01');
    for (const nombre of ['1 semana', '15 días', '30 días']) expect(duracion.getByRole('button', { name: nombre })).toHaveAttribute('aria-pressed', 'false');
  });

  it('arma una promoción de varios productos: busca, filtra por categoría, tilda a mano, revisa y crea con el mismo descuento', async () => {
    const user = userEvent.setup();
    const api = BASE({ 'POST /promociones/lote': () => json(lotePromos(), 201) });
    await abrirEditor();

    // Buscar por nombre o marca y elegir todos los resultados.
    await user.type(screen.getByLabelText('Buscar productos'), 'coca');
    expect(await screen.findByText('2 productos con estos filtros')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elegir los 2' }));
    expect(screen.getByRole('button', { name: 'Quitar los 2' })).toHaveAttribute('aria-pressed', 'true');

    // Por categoría: los que ya estaban no se repiten, y lo elegido se conserva al cambiar el filtro.
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await user.selectOptions(screen.getByLabelText('Categoría'), '2');
    expect(await screen.findByText('3 productos con estos filtros')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elegir los 3' }));
    expect(screen.getByText('3 elegidos')).toBeInTheDocument();

    // A mano: se suma uno y se saca otro.
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await elegir(user, YERBA.nombre);
    await user.click(await screen.findByRole('checkbox', { name: 'Elegir Sprite 2,25 L' }));
    expect(screen.getByText('3 elegidos')).toBeInTheDocument();

    // El descuento calcula el precio de cada uno (al peso) y el atajo elegido se resalta.
    await user.click(screen.getByRole('button', { name: '15%' }));
    expect(screen.getByRole('button', { name: '15%' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '10%' })).toHaveAttribute('aria-pressed', 'false');
    const lista = within(await revisar(user));
    expect(lista.getAllByText('$20.400', { selector: 'strong' })).toHaveLength(2); // 24.000 − 15%, las dos Coca-Cola
    expect(lista.getByText('$52.700', { selector: 'strong' })).toBeInTheDocument(); // 62.000 − 15%
    expect(screen.getByText('3 productos · −15%')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Nombre de la promoción'), '  Semana Coca-Cola ');
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/promociones/lote')?.cuerpo).toMatchObject({ productoIds: [2, 20, 1], descuento: 15, titulo: 'Semana Coca-Cola' }));
    expect(await screen.findByText(/Listo: 2 productos en oferta \(«Semana Coca-Cola»\)/)).toBeInTheDocument();
  });

  it('desde la lista de elegidos se puede sacar un producto', async () => {
    const user = userEvent.setup();
    BASE();
    await abrirEditor();
    await elegir(user, YERBA.nombre);
    await elegir(user, 'Sprite 2,25 L');
    expect(screen.getByText('2 elegidos')).toBeInTheDocument();
    await revisar(user);
    await user.click(screen.getByRole('button', { name: 'Sacar Sprite 2,25 L de la promoción' }));
    expect(screen.getByText('1 elegido')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Elegir Sprite 2,25 L' })).not.toBeChecked();
  });

  it('no deja crear sin productos o sin descuento, y avisa si el servidor rechaza (por ejemplo, por una oferta que ya existe)', async () => {
    const user = userEvent.setup();
    const api = BASE({ 'POST /promociones/lote': () => errorApi(409, 'PROMOCION_SUPERPUESTA', 'Ya tienen otra oferta en esas fechas: Sprite 2,25 L. Cambiá las fechas, sacalos de la selección o pausá la otra oferta.') });
    await abrirEditor();
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(screen.getByText('Elegí al menos un producto')).toBeInTheDocument();
    expect(screen.getByText('Indicá el descuento')).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.ruta === '/promociones/lote')).toBe(false);

    await elegir(user, 'Sprite 2,25 L');
    await elegir(user, YERBA.nombre);
    await user.type(screen.getByLabelText('Descuento (%)'), '120');
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(screen.getByText('Tiene que ser entre 1 y 95')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Descuento (%)'));
    await user.type(screen.getByLabelText('Descuento (%)'), '10');
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(await screen.findByText(/Ya tienen otra oferta en esas fechas: Sprite/)).toBeInTheDocument();
  });

  it('con un solo producto no deja un precio que no baja el normal ni fechas al revés', async () => {
    const user = userEvent.setup();
    const api = BASE();
    await abrirEditor();
    await elegir(user, YERBA.nombre);
    await user.type(screen.getByLabelText('o precio de oferta'), String(Number(YERBA.precio) + 100));
    const desde = screen.getByLabelText('Desde');
    await user.clear(desde);
    await user.type(desde, '2099-12-31');
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(screen.getByText(/Tiene que ser menor al precio normal/)).toBeInTheDocument();
    expect(screen.getByText('No puede ser antes del inicio')).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.metodo === 'POST' && l.ruta.startsWith('/promociones'))).toBe(false);
  });

  it('avisa si una búsqueda no encuentra productos', async () => {
    const user = userEvent.setup();
    BASE();
    await abrirEditor();
    await user.type(screen.getByLabelText('Buscar productos'), 'zzz');
    expect(await screen.findByText('No hay productos con esos filtros.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Elegir los/ })).not.toBeInTheDocument();
  });

  it('el afiche se valida, se ve en la vista previa y se sube después de crear la promoción', async () => {
    // applyAccept: false → el navegador deja elegir cualquier archivo (arrastrando, por ejemplo): la validación tiene que atajarlo igual.
    const user = userEvent.setup({ applyAccept: false });
    const api = BASE({
      'POST /promociones': () => json(promocion({ id: 9, productoId: YERBA.id }), 201),
      'PUT /promociones/9/imagen': () => json(promocion({ id: 9, imagenUrl: '/uploads/promociones/9.png' })),
    });
    await abrirEditor();
    await elegir(user, YERBA.nombre);
    await user.click(screen.getByRole('button', { name: '10%' }));
    const entrada = screen.getByLabelText('Elegir el afiche');

    await user.upload(entrada, new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('La imagen tiene que ser JPG, PNG o WebP')).toBeInTheDocument();
    const grande = new File(['x'], 'grande.png', { type: 'image/png' });
    Object.defineProperty(grande, 'size', { value: 3 * 1024 * 1024 });
    await user.upload(entrada, grande);
    expect(await screen.findByText('La imagen no puede pesar más de 2 MB')).toBeInTheDocument();

    await user.upload(entrada, new File(['png'], 'afiche.png', { type: 'image/png' }));
    expect(screen.queryByText(/no puede pesar/)).not.toBeInTheDocument();
    expect(screen.getByAltText('Vista previa del afiche')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    await screen.findByText(/Listo: Coca-Cola 2,25 L en oferta/);
    const subida = api.llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/promociones/9/imagen');
    expect(subida?.tipoContenido).toBe('image/png');
    expect(subida?.cuerpo).toBeInstanceOf(File);
  });

  it('si el afiche no se puede subir, la promoción igual queda creada y se avisa', async () => {
    const user = userEvent.setup();
    BASE({
      'POST /promociones/lote': () => json(lotePromos(), 201),
      'PUT /promociones/lote/abc-lote/imagen': () => errorApi(500, 'ERROR', 'falló'),
    });
    await abrirEditor();
    await elegir(user, YERBA.nombre);
    await elegir(user, 'Sprite 2,25 L');
    await user.click(screen.getByRole('button', { name: '10%' }));
    await user.upload(screen.getByLabelText('Elegir el afiche'), new File(['png'], 'afiche.png', { type: 'image/png' }));
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(await screen.findByText(/No se pudo subir el afiche/)).toBeInTheDocument();
  });

  it('la lista muestra la promoción de varios productos en una sola tarjeta, con el rango de descuento y sus productos', async () => {
    const user = userEvent.setup();
    BASE({ 'GET /promociones': () => json([...lotePromos(), promocion({ id: 30, productoId: 21, producto: { nombre: 'Sprite 2,25 L', codigo: null, imagenUrl: null, unidadVenta: 'pack', unidadesPorBulto: 6 } })]) });
    renderizar('/promociones');
    const lista = await screen.findByRole('list', { name: 'Promociones' });
    const tarjetas = within(lista).getAllByRole('listitem', { name: '' }).filter((li) => li.parentElement === lista);
    expect(tarjetas).toHaveLength(2); // el lote cuenta como una
    const lote = within(tarjetas[0]!);
    expect(lote.getByRole('heading', { name: 'Semana Coca-Cola' })).toBeInTheDocument();
    expect(lote.getByText('2 productos con el mismo descuento')).toBeInTheDocument();
    expect(lote.getByLabelText('15 por ciento de descuento')).toBeInTheDocument();
    expect(lote.queryByText('Coca-Cola Sin Azúcar 2,25 L')).not.toBeInTheDocument();
    await user.click(lote.getByRole('button', { name: 'Ver los 2 productos' }));
    const productos = within(lote.getByRole('list', { name: 'Productos de Semana Coca-Cola' }));
    expect(productos.getByText('Coca-Cola Sin Azúcar 2,25 L')).toBeInTheDocument();
    expect(productos.getAllByText('$20.400')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /Vigentes/ })).toHaveTextContent('2');
  });

  it('pausa y activa todos los productos de la promoción juntos', async () => {
    const user = userEvent.setup();
    const api = BASE({
      'GET /promociones': () => json(lotePromos()),
      'PATCH /promociones/lote/abc-lote': () => json(lotePromos({ activa: false, estado: 'pausada' })),
    });
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Pausar la promoción Semana Coca-Cola' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/promociones/lote/abc-lote')?.cuerpo).toEqual({ activa: false }));
    expect(await screen.findByText(/Pausamos la promoción «Semana Coca-Cola»/)).toBeInTheDocument();
  });

  it('edita el nombre, el descuento y las fechas de todo el lote', async () => {
    const user = userEvent.setup();
    const api = BASE({ 'GET /promociones': () => json(lotePromos()), 'PATCH /promociones/lote/abc-lote': () => json(lotePromos({ descuento: 20 })) });
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Editar la promoción Semana Coca-Cola' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar promoción' });
    expect(within(dialogo).getByText(/abarca/)).toHaveTextContent('2 productos');
    expect(within(dialogo).getByLabelText('Descuento (%)')).toHaveValue('15');
    expect(within(dialogo).getByRole('button', { name: '15%' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialogo).getByRole('button', { name: '20%' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/promociones/lote/abc-lote')?.cuerpo).toEqual({ titulo: 'Semana Coca-Cola', descuento: 20, desde: '2030-05-14', hasta: '2030-05-20' }));
    expect(await screen.findByText(/Guardamos los cambios de la promoción «Semana Coca-Cola»/)).toBeInTheDocument();
  });

  it('en la edición de la promoción se cambia o se quita el afiche', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const api = BASE({
      'GET /promociones': () => json(lotePromos({ imagenUrl: '/uploads/promociones/a.png' })),
      'PATCH /promociones/lote/abc-lote': () => json(lotePromos({ imagenUrl: '/uploads/promociones/a.png' })),
      'PUT /promociones/lote/abc-lote/imagen': () => json(lotePromos({ imagenUrl: '/uploads/promociones/b.png' })),
      'DELETE /promociones/lote/abc-lote/imagen': () => json(lotePromos()),
    });
    renderizar('/promociones');
    await user.click(await screen.findByRole('button', { name: 'Editar la promoción Semana Coca-Cola' }));
    let dialogo = await screen.findByRole('dialog', { name: 'Editar promoción' });
    expect(within(dialogo).getByAltText('Vista previa del afiche')).toHaveAttribute('src', '/uploads/promociones/a.png');

    // Elegir otra imagen: se sube al guardar.
    await user.upload(within(dialogo).getByLabelText('Elegir el afiche'), new File(['png'], 'nuevo.png', { type: 'image/png' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'PUT' && l.ruta === '/promociones/lote/abc-lote/imagen')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Editar promoción' })).not.toBeInTheDocument());

    // Quitar el afiche: se borra al guardar.
    await user.click(await screen.findByRole('button', { name: 'Editar la promoción Semana Coca-Cola' }));
    dialogo = await screen.findByRole('dialog', { name: 'Editar promoción' });
    await user.click(within(dialogo).getByRole('button', { name: 'Quitar' }));
    expect(within(dialogo).queryByAltText('Vista previa del afiche')).not.toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/promociones/lote/abc-lote/imagen')).toBe(true));
  });

  it('borra un lote programado con confirmación', async () => {
    const user = userEvent.setup();
    const api = BASE({ 'GET /promociones': () => json(lotePromos({ estado: 'programada', desde: '2030-06-01', hasta: '2030-06-10' })), 'DELETE /promociones/lote/abc-lote': () => sinContenido() });
    renderizar('/promociones');
    await user.click(await screen.findByRole('tab', { name: /Programadas/ }));
    await user.click(await screen.findByRole('button', { name: 'Borrar la promoción Semana Coca-Cola' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Borrar esta promoción?' });
    expect(within(dialogo).getByText(/son 2 productos/)).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, borrarla' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/promociones/lote/abc-lote')).toBe(true));
  });
});
