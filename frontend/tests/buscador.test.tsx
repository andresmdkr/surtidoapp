import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { COMERCIOS, PRODUCTOS } from './datos';
import { pedidoDetalle, pedidoResumen, PRODUCTOS_CATALOGO } from './datos-pedidos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_REPARTIDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[]): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite: 4 });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /reportes/resumen': () => json({ error: { codigo: 'X', mensaje: 'no importa' } }, 500),
    'GET /pedidos': () => json(pagina([pedidoResumen({ id: 7, numero: 1600 })])),
    'GET /comercios': () => json(pagina(COMERCIOS.slice(0, 2))),
    'GET /productos': () => json(pagina(PRODUCTOS.slice(0, 2))),
    'GET /catalogo': () => json(pagina(PRODUCTOS_CATALOGO.slice(0, 2))),
    'GET /pedidos/7': () => json(pedidoDetalle({ id: 7, numero: 1600 })),
    ...extra,
  });
}
const llamadasA = (llamadas: LlamadaRegistrada[], ruta: string): LlamadaRegistrada[] => llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta);

describe('buscador global', () => {
  it('se abre con Ctrl K, busca en pedidos, comercios y productos, y agrupa los resultados', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/configuracion');
    await screen.findByRole('heading', { name: 'Configuración' });
    await user.keyboard('{Control>}k{/Control}');
    const dialogo = await screen.findByRole('dialog', { name: 'Buscador' });
    expect(within(dialogo).getByText(/Escribí al menos 2 letras/)).toBeInTheDocument();
    await user.type(within(dialogo).getByRole('combobox'), 'pepe');
    const lista = await within(dialogo).findByRole('listbox', { name: 'Resultados' });
    await waitFor(() => expect(within(lista).getAllByRole('option').length).toBeGreaterThanOrEqual(3));
    expect(within(lista).getByText('Pedido #1600')).toBeInTheDocument();
    expect(within(dialogo).getByText('Pedidos')).toBeInTheDocument();
    expect(within(dialogo).getByText('Comercios')).toBeInTheDocument();
    expect(within(dialogo).getByText('Productos')).toBeInTheDocument();
    expect(llamadasA(llamadas, '/pedidos').at(-1)?.consulta.buscar).toBe('pepe');
  });

  it('no busca con menos de 2 letras (no satura al servidor)', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'a');
    await new Promise((r) => setTimeout(r, 400));
    expect(llamadasA(llamadas, '/pedidos')).toHaveLength(0);
  });

  it('con el teclado: flechas para elegir, Enter para ir a la pantalla y Escape para cerrar', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    const caja = screen.getByRole('combobox');
    await user.type(caja, 'pedro');
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThanOrEqual(3));
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}{Enter}');
    expect(await screen.findByRole('heading', { name: 'Pedido #1600' })).toBeInTheDocument(); // fue al pedido
    expect(screen.queryByRole('dialog', { name: 'Buscador' })).not.toBeInTheDocument();

    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('dialog', { name: 'Buscador' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Buscador' })).not.toBeInTheDocument();
  });

  it('al elegir un producto, el administrador va directo a ese producto (abre su ficha), no a toda la lista', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /productos/1': () => json(PRODUCTOS[0]), 'GET /categorias': () => json([]) });
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'yerba');
    await user.click(await screen.findByRole('button', { name: /Yerba mate Playadito 1 kg/ }));
    const ficha = await screen.findByRole('dialog', { name: /Editar producto/i });
    expect(within(ficha).getByDisplayValue('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    // Al cerrar la ficha queda el catálogo, sin el producto en la dirección.
    await user.click(within(ficha).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: /Editar producto/i })).not.toBeInTheDocument();
  });

  it('para el comercio, elegir un producto deja el catálogo filtrado por ese nombre', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({}, PERFIL_COMERCIO);
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'yerba');
    await user.click(await screen.findByRole('button', { name: new RegExp(PRODUCTOS_CATALOGO[0]!.nombre) }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Catálogo' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Buscar en el catálogo')).toHaveValue(PRODUCTOS_CATALOGO[0]!.nombre);
    await waitFor(() => expect(llamadasA(llamadas, '/catalogo').at(-1)?.consulta.buscar).toBe(PRODUCTOS_CATALOGO[0]!.nombre));
  });

  it('sin resultados lo dice', async () => {
    const user = userEvent.setup();
    servidor({ 'GET /pedidos': () => json(pagina([])), 'GET /comercios': () => json(pagina([])), 'GET /productos': () => json(pagina([])) });
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'zzzz');
    expect(await screen.findByText(/No encontramos nada para “zzzz”/)).toBeInTheDocument();
  });

  it('el comercio busca sus pedidos y el catálogo, pero no consulta comercios', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({}, PERFIL_COMERCIO);
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'yerba');
    await waitFor(() => expect(llamadasA(llamadas, '/catalogo').length).toBeGreaterThan(0));
    expect(llamadasA(llamadas, '/comercios')).toHaveLength(0);
    expect(llamadasA(llamadas, '/productos')).toHaveLength(0);
  });

  it('el repartidor solo busca pedidos y comercios (no tiene acceso al catálogo)', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({}, PERFIL_REPARTIDOR);
    renderizar('/configuracion');
    await user.click(await screen.findByRole('button', { name: 'Buscar pedidos, comercios y productos' }));
    await user.type(screen.getByRole('combobox'), 'pepe');
    await waitFor(() => expect(llamadasA(llamadas, '/pedidos').length).toBeGreaterThan(0));
    expect(llamadasA(llamadas, '/productos')).toHaveLength(0);
  });
});
