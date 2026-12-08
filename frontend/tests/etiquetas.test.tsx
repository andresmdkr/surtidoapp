import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import type { Etiqueta } from '../src/api/etiquetas';
import type { Promocion } from '../src/api/promociones';
import { CATEGORIAS, PRODUCTOS, producto } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, rutasConSesion, sinContenido } from './servidor-falso';

const pagina = <T,>(datos: T[]): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite: 100 });

const ARCOR: Etiqueta = { id: 1, nombre: 'Arcor', cantidadProductos: 2 };
const SIN_TACC: Etiqueta = { id: 2, nombre: 'Sin TACC', cantidadProductos: 0 };
const GALLETITAS = producto({ id: 30, nombre: 'Galletitas Criollitas', precio: '1000.00', etiquetas: [{ id: 1, nombre: 'Arcor' }] });
const ALFAJOR = producto({ id: 31, nombre: 'Alfajor Cabsha', precio: '2000.00', etiquetas: [{ id: 1, nombre: 'Arcor' }] });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, etiquetas: Etiqueta[] = [ARCOR, SIN_TACC]) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /categorias': () => json(CATEGORIAS),
    'GET /etiquetas': () => json(etiquetas),
    'GET /promociones': () => json([] as Promocion[]),
    'GET /productos': (_c, _h, consulta) => {
      const filtro = consulta.get('etiquetaId');
      const buscar = (consulta.get('buscar') ?? '').toLowerCase();
      const todos = [...PRODUCTOS, GALLETITAS, ALFAJOR];
      return json(pagina(todos.filter((p) => (!filtro || p.etiquetas.some((e) => String(e.id) === filtro)) && (!buscar || p.nombre.toLowerCase().includes(buscar)))));
    },
    ...extra,
  });
}

describe('etiquetas de productos', () => {
  it('el catálogo muestra las etiquetas de cada producto y se filtra por etiqueta (con la cantidad entre paréntesis)', async () => {
    const user = userEvent.setup();
    const api = servidor();
    renderizar('/catalogo');
    const tabla = await screen.findByRole('table', { name: 'Productos' });
    expect((await within(tabla).findAllByText(/#Arcor/)).length).toBe(2);
    const filtro = screen.getByLabelText('Etiqueta');
    expect(within(filtro).getByRole('option', { name: 'Arcor (2)' })).toBeInTheDocument();
    expect(within(filtro).getByRole('option', { name: 'Sin TACC (0)' })).toBeInTheDocument();
    await user.selectOptions(filtro, 'Arcor (2)');
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'GET' && l.ruta === '/productos').at(-1)?.consulta).toMatchObject({ etiquetaId: '1' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Productos' })).queryByText('Yerba mate Playadito 1 kg')).not.toBeInTheDocument());
    expect(within(screen.getByRole('table', { name: 'Productos' })).getByText('Galletitas Criollitas')).toBeInTheDocument();
  });

  it('sin etiquetas cargadas, el catálogo no muestra el filtro', async () => {
    servidor({}, []);
    renderizar('/catalogo');
    await screen.findByRole('table', { name: 'Productos' });
    expect(screen.queryByLabelText('Etiqueta')).not.toBeInTheDocument();
  });

  it('el gestor crea una etiqueta (y la abre para ponerle productos), con aviso si el nombre ya existe', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'POST /etiquetas': (c) => ((c as { nombre?: string } | undefined)?.nombre === 'Arcor' ? errorApi(409, 'ETIQUETA_EN_USO', 'Ya existe') : json({ id: 3, nombre: 'Bagley', cantidadProductos: 0 }, 201)) });
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Etiquetas' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Etiquetas' });
    const lista = await within(dialogo).findByRole('list', { name: 'Etiquetas' });
    expect(within(lista).getByText('(2)')).toBeInTheDocument(); // la cantidad de Arcor
    await user.type(within(dialogo).getByLabelText('Nueva etiqueta'), 'Arcor');
    await user.click(within(dialogo).getByRole('button', { name: 'Agregar' }));
    expect(await within(dialogo).findByText('Ya existe una etiqueta con ese nombre')).toBeInTheDocument();
    await user.clear(within(dialogo).getByLabelText('Nueva etiqueta'));
    await user.type(within(dialogo).getByLabelText('Nueva etiqueta'), 'Bagley');
    await user.click(within(dialogo).getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'POST' && l.ruta === '/etiquetas').at(-1)?.cuerpo).toEqual({ nombre: 'Bagley' }));
  });

  it('renombra y elimina una etiqueta (con confirmación)', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'PATCH /etiquetas/1': () => json({ ...ARCOR, nombre: 'Arcor SA' }), 'DELETE /etiquetas/2': () => sinContenido() });
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Etiquetas' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Etiquetas' });
    await user.click(await within(dialogo).findByRole('button', { name: 'Renombrar Arcor' }));
    const campo = within(dialogo).getByLabelText('Nombre de la etiqueta Arcor');
    await user.clear(campo);
    await user.type(campo, 'Arcor SA');
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/etiquetas/1')?.cuerpo).toEqual({ nombre: 'Arcor SA' }));

    await user.click(within(dialogo).getByRole('button', { name: 'Eliminar Sin TACC' }));
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Los productos no se tocan');
    await user.click(within(dialogo).getByRole('button', { name: 'No' }));
    expect(api.llamadas.some((l) => l.metodo === 'DELETE')).toBe(false);
    await user.click(within(dialogo).getByRole('button', { name: 'Eliminar Sin TACC' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, eliminarla' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/etiquetas/2')).toBe(true));
  });

  it('el gestor muestra los productos de una etiqueta, permite sacarlos y sumar otros (por nombre) al instante', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'PUT /etiquetas/1/productos': () => json(ARCOR) });
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Etiquetas' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Etiquetas' });
    await user.click(await within(dialogo).findByRole('button', { name: 'Productos de Arcor' }));
    const productos = await within(dialogo).findByRole('region', { name: 'Productos de Arcor' });
    expect(await within(productos).findByText('Galletitas Criollitas')).toBeInTheDocument();
    expect(within(productos).getByText('Alfajor Cabsha')).toBeInTheDocument();

    await user.click(within(productos).getByRole('button', { name: 'Sacar la etiqueta a Galletitas Criollitas' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/etiquetas/1/productos')?.cuerpo).toEqual({ quitar: [30] }));

    await user.type(within(dialogo).getByLabelText(/Por nombre o marca/), 'yerba');
    await user.click(within(dialogo).getByRole('button', { name: 'Agregar todos' }));
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'PUT').at(-1)?.cuerpo).toEqual({ agregar: [PRODUCTOS[0]!.id] }));
    expect(await within(dialogo).findByText(/Le pusimos la etiqueta a 1 producto que coinciden con «yerba»/)).toBeInTheDocument();

    // Volver a la lista de etiquetas.
    await user.click(within(dialogo).getByRole('button', { name: 'Etiquetas' }));
    expect(await within(dialogo).findByRole('list', { name: 'Etiquetas' })).toBeInTheDocument();
  });

  it('el formulario del producto deja elegir etiquetas, crear una nueva en el momento y las envía al guardar', async () => {
    const user = userEvent.setup();
    const api = servidor({
      'POST /etiquetas': () => json({ id: 5, nombre: 'Verano', cantidadProductos: 0 }, 201),
      'POST /productos': () => json(producto({ id: 99, nombre: 'Alfajor nuevo' }), 201),
    });
    renderizar('/catalogo');
    await screen.findByRole('table', { name: 'Productos' });
    await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
    await user.type(within(dialogo).getByLabelText('Nombre'), 'Alfajor nuevo');
    await user.type(within(dialogo).getByLabelText('Precio con IVA'), '1500');
    const grupo = await within(dialogo).findByRole('group', { name: 'Etiquetas del producto' });
    const arcor = within(grupo).getByRole('button', { name: 'Arcor' });
    expect(arcor).toHaveAttribute('aria-pressed', 'false');
    await user.click(arcor);
    expect(arcor).toHaveAttribute('aria-pressed', 'true');
    await user.type(within(dialogo).getByLabelText('Nueva etiqueta'), 'Verano');
    await user.click(within(dialogo).getByRole('button', { name: 'Crear y poner' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/etiquetas')?.cuerpo).toEqual({ nombre: 'Verano' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Crear producto' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/productos')?.cuerpo).toMatchObject({ etiquetaIds: [1, 5] }));
  });

  it('al editar un producto se ven sus etiquetas marcadas y se puede sacar una', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'PATCH /productos/30': () => json(GALLETITAS) });
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Editar Galletitas Criollitas' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar producto' });
    const grupo = await within(dialogo).findByRole('group', { name: 'Etiquetas del producto' });
    expect(within(grupo).getByRole('button', { name: 'Arcor' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(grupo).getByRole('button', { name: 'Arcor' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/productos/30')?.cuerpo).toMatchObject({ etiquetaIds: [] }));
  });

  it('al armar una promoción se filtra por etiqueta (con la cantidad entre paréntesis) y se eligen todos sus productos', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'POST /promociones/lote': () => json([], 201) });
    renderizar('/promociones/nueva');
    const chips = await screen.findByRole('group', { name: 'Etiquetas' });
    expect(within(chips).getByRole('button', { name: 'Arcor (2)' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(chips).getByRole('button', { name: 'Arcor (2)' }));
    expect(within(chips).getByRole('button', { name: 'Arcor (2)' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('2 productos con estos filtros')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elegir los 2' }));
    await user.click(screen.getByRole('button', { name: '10%' }));
    await user.click(screen.getByText('Ver y revisar'));
    const lista = within(screen.getByRole('list', { name: 'Productos elegidos' }));
    expect(lista.getByText('Galletitas Criollitas')).toBeInTheDocument();
    expect(lista.getByText('Alfajor Cabsha')).toBeInTheDocument();
    expect(lista.getByText('$900', { selector: 'strong' })).toBeInTheDocument();
    expect(lista.getByText('$1.800', { selector: 'strong' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Crear promoción' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/promociones/lote')?.cuerpo).toMatchObject({ productoIds: [30, 31], descuento: 10 }));
  });
});
