import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { CATEGORIAS, PRODUCTOS, producto, productoCatalogo } from './datos';
import { renderizar } from './renderizar';
import {
  errorApi,
  instalarServidorFalso,
  json,
  PERFIL_ADMIN,
  PERFIL_COMERCIO,
  rutasConSesion,
  sinContenido,
  type LlamadaRegistrada,
} from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length, numero = 1, limite = 20): Pagina<T> => ({ datos, total, pagina: numero, limite });

const PERFIL_VENDEDOR = { ...PERFIL_COMERCIO, id: 2, rol: 'vendedor' as const, nombre: 'Lucía Fernández', comercio: null, comercioId: null };

/** Servidor falso del administrador con catálogo, categorías y alertas. */
function servidorAdmin(extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /categorias': () => json(CATEGORIAS),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /productos': () => json(pagina(PRODUCTOS)),
    ...extra,
  });
}

/** Espera la tabla y que ya hayan llegado sus filas (la tabla aparece primero, con sus encabezados). */
const tablaCargada = async (): Promise<HTMLElement> => {
  const tabla = await screen.findByRole('table', { name: 'Productos' });
  await within(tabla).findByText('Yerba mate Playadito 1 kg');
  return tabla;
};

const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined =>
  llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;

describe('Catálogo y precios (administración)', () => {
  it('lista los productos con precio con IVA, precio sin IVA, presentación, stock y estado', async () => {
    servidorAdmin();
    renderizar('/catalogo');
    expect(await screen.findByRole('heading', { level: 1, name: 'Catálogo y precios' })).toBeInTheDocument();

    const tabla = await tablaCargada();
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas).toHaveLength(3);

    const yerba = within(filas[0]!);
    expect(yerba.getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(yerba.getByText('$62.000')).toBeInTheDocument();
    expect(yerba.getByText('Sin IVA $51.240')).toBeInTheDocument();
    expect(yerba.getByText('Caja x 10')).toBeInTheDocument();
    expect(yerba.getByText('IVA 21 %')).toBeInTheDocument();
    expect(yerba.getByText('Activo')).toBeInTheDocument();
    expect(yerba.queryByText('Stock bajo')).not.toBeInTheDocument();

    const coca = within(filas[1]!);
    expect(coca.getByText('Stock bajo')).toBeInTheDocument();
    expect(coca.getByText('Pack x 6')).toBeInTheDocument();

    const leche = within(filas[2]!);
    expect(leche.getByText('Sin stock')).toBeInTheDocument();
    expect(leche.getByText('Inactivo')).toBeInTheDocument();
    expect(leche.getByText('IVA 10,5 %')).toBeInTheDocument();
    expect(leche.getByText('Sin código ni categoría')).toBeInTheDocument();

    expect(screen.getByText(/3 productos\. Los precios incluyen IVA\./)).toBeInTheDocument();
  });

  it('busca con un pequeño retraso, filtra por categoría, estado y stock bajo, y vuelve a la página 1', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorAdmin();
    renderizar('/catalogo');
    await tablaCargada();

    await user.type(screen.getByLabelText('Buscar producto'), 'yerba');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')?.buscar).toBe('yerba'));
    // No se consultó letra por letra.
    expect(llamadas.filter((l) => l.ruta === '/productos' && l.consulta.buscar && l.consulta.buscar !== 'yerba')).toHaveLength(0);

    await user.selectOptions(screen.getByLabelText('Categoría'), 'Bebidas');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')?.categoriaId).toBe('2'));
    await user.selectOptions(screen.getByLabelText('Estado'), 'Inactivos');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')?.estado).toBe('inactivos'));
    await user.click(screen.getByLabelText('Solo stock bajo'));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')?.bajoStock).toBe('true'));
    expect(ultimaConsulta(llamadas, '/productos')).toMatchObject({ pagina: '1', buscar: 'yerba', categoriaId: '2', estado: 'inactivos' });
  });

  it('ordena al tocar los encabezados y alterna el sentido', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorAdmin();
    renderizar('/catalogo');
    await tablaCargada();

    await user.click(screen.getByRole('button', { name: /Precio/ }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')).toMatchObject({ orden: 'precio', direccion: 'asc' }));
    expect(screen.getByRole('columnheader', { name: /Precio/ })).toHaveAttribute('aria-sort', 'ascending');
    await user.click(screen.getByRole('button', { name: /Precio/ }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')).toMatchObject({ orden: 'precio', direccion: 'desc' }));
    expect(screen.getByRole('columnheader', { name: /Precio/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('pagina de a 20 y muestra el rango', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorAdmin({
      'GET /productos': (_c, _h, q) => json(pagina(PRODUCTOS.slice(0, 2), 45, Number(q.get('pagina') ?? 1))),
    });
    renderizar('/catalogo');
    expect(await screen.findByText('Mostrando 1–20 de 45')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Mostrando 21–40 de 45')).toBeInTheDocument();
    expect(ultimaConsulta(llamadas, '/productos')?.pagina).toBe('2');
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeEnabled();
  });

  it('muestra un mensaje cuando no hay resultados y cuando falla la carga', async () => {
    servidorAdmin({ 'GET /productos': () => json(pagina([])) });
    const { unmount } = renderizar('/catalogo');
    expect(await screen.findByText('Todavía no cargaste productos')).toBeInTheDocument();
    unmount();

    servidorAdmin({ 'GET /productos': () => errorApi(500, 'ERROR_INTERNO') });
    renderizar('/catalogo');
    expect(await screen.findByText(/No se pudo cargar el catálogo/)).toBeInTheDocument();
  });

  describe('alta de productos', () => {
    it('valida antes de enviar y muestra el precio sin IVA mientras se escribe', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorAdmin();
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));

      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      await user.click(within(dialogo).getByRole('button', { name: 'Crear producto' }));
      expect(await within(dialogo).findByText('Escribí el nombre del producto')).toBeInTheDocument();
      expect(within(dialogo).getByText('Escribí un precio válido, mayor a cero')).toBeInTheDocument();
      expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/productos')).toBe(false);

      await user.type(within(dialogo).getByLabelText('Precio con IVA'), '1210');
      expect(within(dialogo).getByText('Sin IVA: $1.000,00')).toBeInTheDocument();
      await user.selectOptions(within(dialogo).getByLabelText('IVA'), '10,5 %');
      expect(within(dialogo).getByText('Sin IVA: $1.095,02')).toBeInTheDocument();
    });

    it('crea el producto con los datos normalizados, cierra la ventana y avisa', async () => {
      const user = userEvent.setup();
      const creado = producto({ id: 99, nombre: 'Alfajor nuevo', codigo: 'ALF-9', precio: '1234.50' });
      const { llamadas } = servidorAdmin({ 'POST /productos': () => json(creado, 201) });
      renderizar('/catalogo');
      await tablaCargada();
      const antes = llamadas.filter((l) => l.metodo === 'GET' && l.ruta === '/productos').length;

      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      await user.type(within(dialogo).getByLabelText('Nombre'), '  Alfajor nuevo ');
      await user.type(within(dialogo).getByLabelText('Código'), 'ALF-9');
      await user.selectOptions(within(dialogo).getByLabelText('Categoría'), 'Panadería');
      await user.selectOptions(within(dialogo).getByLabelText('Se vende por'), 'Caja');
      await user.clear(within(dialogo).getByLabelText('Unidades por bulto'));
      await user.type(within(dialogo).getByLabelText('Unidades por bulto'), '24');
      await user.type(within(dialogo).getByLabelText('Precio con IVA'), '1.234,5');
      await user.clear(within(dialogo).getByLabelText('Stock mínimo'));
      await user.type(within(dialogo).getByLabelText('Stock mínimo'), '6');
      await user.clear(within(dialogo).getByLabelText('Stock inicial'));
      await user.type(within(dialogo).getByLabelText('Stock inicial'), '12');
      await user.click(within(dialogo).getByRole('button', { name: 'Crear producto' }));

      expect(await screen.findByText('Creamos “Alfajor nuevo”.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/productos')?.cuerpo).toEqual({
        nombre: 'Alfajor nuevo',
        codigo: 'ALF-9',
        descripcion: null,
        categoriaId: 3,
        unidadVenta: 'caja',
        unidadesPorBulto: 24,
        precio: '1234.50',
        alicuotaIva: 21,
        stockMinimo: 6,
        stockInicial: 12,
        etiquetaIds: [],
      });
      // La lista se vuelve a pedir para mostrar el producto nuevo.
      await waitFor(() => expect(llamadas.filter((l) => l.metodo === 'GET' && l.ruta === '/productos').length).toBeGreaterThan(antes));
    });

    it('muestra bajo el campo cuando el código ya existe y deja la ventana abierta', async () => {
      const user = userEvent.setup();
      servidorAdmin({ 'POST /productos': () => errorApi(409, 'CODIGO_EN_USO', 'Ya existe un producto con ese código') });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      await user.type(within(dialogo).getByLabelText('Nombre'), 'Producto repetido');
      await user.type(within(dialogo).getByLabelText('Código'), 'YER-001');
      await user.type(within(dialogo).getByLabelText('Precio con IVA'), '500');
      await user.click(within(dialogo).getByRole('button', { name: 'Crear producto' }));
      expect(await within(dialogo).findByText('Ya existe un producto con ese código')).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Nuevo producto' })).toBeInTheDocument();
    });

    it('se cierra con Escape y con Cancelar, y devuelve el foco al botón que lo abrió', async () => {
      const user = userEvent.setup();
      servidorAdmin();
      renderizar('/catalogo');
      await tablaCargada();
      const abrir = screen.getByRole('button', { name: 'Nuevo producto' });
      await user.click(abrir);
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(abrir).toHaveFocus();

      await user.click(abrir);
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('«Completar con el asistente» lee la etiqueta de la foto y propone nombre, descripción, categoría y unidades por bulto', async () => {
      const user = userEvent.setup();
      const categoria = CATEGORIAS[1]!;
      const { llamadas } = servidorAdmin({
        'GET /productos/leer-etiqueta': () => json({ disponible: true }),
        'POST /productos/leer-etiqueta': () => json({ legible: true, motivo: null, nombre: 'Yerba Mate Playadito Suave 1 kg', descripcion: 'Yerba mate suave.', categoriaId: categoria.id, unidadesPorBulto: 10 }),
      });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      // Sin foto no se ofrece.
      expect(within(dialogo).queryByRole('button', { name: 'Completar con el asistente' })).not.toBeInTheDocument();
      await user.upload(within(dialogo).getByLabelText('Elegir imagen'), new File(['png'], 'foto.png', { type: 'image/png' }));
      await user.click(await within(dialogo).findByRole('button', { name: 'Completar con el asistente' }));

      expect(await within(dialogo).findByText(/Completé nombre, descripción, categoría, unidades por bulto/)).toBeInTheDocument();
      expect(within(dialogo).getByLabelText('Nombre')).toHaveValue('Yerba Mate Playadito Suave 1 kg');
      expect(within(dialogo).getByLabelText('Unidades por bulto')).toHaveValue('10');
      expect(within(dialogo).getByLabelText('Categoría')).toHaveValue(String(categoria.id));
      const lectura = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/productos/leer-etiqueta');
      expect(lectura?.tipoContenido).toBe('image/png');
    });

    it('desde la pantalla del catálogo se ofrece cargar con una foto: abre la ficha ya completada por el asistente', async () => {
      const user = userEvent.setup();
      const categoria = CATEGORIAS[1]!;
      const { llamadas } = servidorAdmin({
        'GET /productos/leer-etiqueta': () => json({ disponible: true }),
        'POST /productos/leer-etiqueta': () => json({ legible: true, motivo: null, nombre: 'Fideos Matarazzo Spaghetti 500 g', descripcion: 'Fideos secos.', categoriaId: categoria.id, unidadesPorBulto: 12 }),
      });
      renderizar('/catalogo');
      await tablaCargada();
      const oferta = await screen.findByRole('region', { name: 'Cargar con una foto' });
      expect(within(oferta).getByText('Cargá un producto con una foto')).toBeInTheDocument();
      await user.upload(within(oferta).getByLabelText('Foto del producto'), new File(['png'], 'foto.png', { type: 'image/png' }));

      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      expect(await within(dialogo).findByText(/Completé nombre, descripción, categoría, unidades por bulto/)).toBeInTheDocument();
      expect(within(dialogo).getByLabelText('Nombre')).toHaveValue('Fideos Matarazzo Spaghetti 500 g');
      expect(within(dialogo).getByAltText('Vista previa del producto')).toBeInTheDocument();
      expect(llamadas.filter((l) => l.metodo === 'POST' && l.ruta === '/productos/leer-etiqueta')).toHaveLength(1); // una sola lectura
    });

    it('sin el asistente activado no se ofrece cargar con una foto', async () => {
      servidorAdmin({ 'GET /productos/leer-etiqueta': () => json({ disponible: false }) });
      renderizar('/catalogo');
      await tablaCargada();
      expect(screen.queryByRole('region', { name: 'Cargar con una foto' })).not.toBeInTheDocument();
    });

    it('si la foto no se puede leer, lo explica y no toca la ficha; sin el asistente activado no hay botón', async () => {
      const user = userEvent.setup();
      servidorAdmin({
        'GET /productos/leer-etiqueta': () => json({ disponible: true }),
        'POST /productos/leer-etiqueta': () => json({ legible: false, motivo: 'La foto está movida.', nombre: null, descripcion: null, categoriaId: null, unidadesPorBulto: null }),
      });
      const { unmount } = renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      await user.type(within(dialogo).getByLabelText('Nombre'), 'Lo que escribí');
      await user.upload(within(dialogo).getByLabelText('Elegir imagen'), new File(['png'], 'foto.png', { type: 'image/png' }));
      await user.click(await within(dialogo).findByRole('button', { name: 'Completar con el asistente' }));
      expect(await within(dialogo).findByText('La foto está movida.')).toBeInTheDocument();
      expect(within(dialogo).getByLabelText('Nombre')).toHaveValue('Lo que escribí');
      unmount();

      servidorAdmin({ 'GET /productos/leer-etiqueta': () => json({ disponible: false }) });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const otro = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      await user.upload(within(otro).getByLabelText('Elegir imagen'), new File(['png'], 'foto.png', { type: 'image/png' }));
      expect(await within(otro).findByAltText('Vista previa del producto')).toBeInTheDocument();
      expect(within(otro).queryByRole('button', { name: 'Completar con el asistente' })).not.toBeInTheDocument();
    });

    it('rechaza lo que no es una imagen, avisa si no se puede achicar una foto pesada y sube la imagen después de guardar', async () => {
      // applyAccept: false → el navegador deja elegir cualquier archivo (arrastrando, por ejemplo): la validación tiene que atajarlo igual.
      const user = userEvent.setup({ applyAccept: false });
      const guardado = producto({ id: 7, nombre: 'Con imagen' });
      const { llamadas } = servidorAdmin({
        'POST /productos': () => json(guardado, 201),
        'PUT /productos/7/imagen': () => json({ ...guardado, imagenUrl: '/uploads/productos/x.png' }),
      });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo producto' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nuevo producto' });
      const entrada = within(dialogo).getByLabelText('Elegir imagen');

      await user.upload(entrada, new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
      expect(await within(dialogo).findByText('Elegí una imagen (JPG, PNG o WebP).')).toBeInTheDocument();

      const grande = new File(['x'], 'grande.png', { type: 'image/png' });
      Object.defineProperty(grande, 'size', { value: 3 * 1024 * 1024 });
      await user.upload(entrada, grande);
      // Una foto de más de 2 MB se achica; si el navegador no puede abrirla (aquí no hay lienzo), lo dice.
      expect(await within(dialogo).findByText(/No se pudo abrir esa imagen/)).toBeInTheDocument();

      await user.upload(entrada, new File(['png'], 'foto.png', { type: 'image/png' }));
      expect(within(dialogo).queryByText(/No se pudo abrir/)).not.toBeInTheDocument();
      expect(within(dialogo).getByAltText('Vista previa del producto')).toBeInTheDocument();

      await user.type(within(dialogo).getByLabelText('Nombre'), 'Con imagen');
      await user.type(within(dialogo).getByLabelText('Precio con IVA'), '900');
      await user.click(within(dialogo).getByRole('button', { name: 'Crear producto' }));
      await screen.findByText('Creamos “Con imagen”.');

      const subida = llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/productos/7/imagen');
      expect(subida?.tipoContenido).toBe('image/png');
      expect(subida?.cuerpo).toBeInstanceOf(File);
    });
  });

  describe('edición de productos', () => {
    it('abre con los datos cargados, no permite tocar el stock y guarda solo lo que se cambió', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorAdmin({ 'PATCH /productos/1': () => json(producto({ precio: '65000.00' })) });
      renderizar('/catalogo');
      const tabla = await tablaCargada();
      await user.click(within(tabla).getByRole('button', { name: 'Editar Yerba mate Playadito 1 kg' }));

      const dialogo = await screen.findByRole('dialog', { name: 'Editar producto' });
      expect(within(dialogo).getByLabelText('Nombre')).toHaveValue('Yerba mate Playadito 1 kg');
      expect(within(dialogo).getByLabelText('Código')).toHaveValue('YER-001');
      expect(within(dialogo).getByLabelText('Precio con IVA')).toHaveValue('62000');
      expect(within(dialogo).getByLabelText('Categoría')).toHaveValue('1');
      expect(within(dialogo).queryByLabelText('Stock inicial')).not.toBeInTheDocument();
      expect(within(dialogo).getByText(/Stock actual:/)).toHaveTextContent('Stock actual: 40');

      await user.clear(within(dialogo).getByLabelText('Precio con IVA'));
      await user.type(within(dialogo).getByLabelText('Precio con IVA'), '65000');
      await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText('Guardamos los cambios de “Yerba mate Playadito 1 kg”.')).toBeInTheDocument();
      const cuerpo = llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo as Record<string, unknown>;
      expect(cuerpo).toMatchObject({ precio: '65000.00', nombre: 'Yerba mate Playadito 1 kg', activo: true });
      expect(cuerpo).not.toHaveProperty('stock');
      expect(cuerpo).not.toHaveProperty('stockInicial');
    });

    it('permite desactivar un producto', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorAdmin({ 'PATCH /productos/1': () => json(producto({ activo: false })) });
      renderizar('/catalogo');
      const tabla = await tablaCargada();
      await user.click(within(tabla).getByRole('button', { name: 'Editar Yerba mate Playadito 1 kg' }));
      const dialogo = await screen.findByRole('dialog');
      await user.click(within(dialogo).getByLabelText(/Producto activo/));
      await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText(/Guardamos los cambios/);
      expect((llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo as { activo: boolean }).activo).toBe(false);
    });
  });

  describe('categorías', () => {
    it('lista con la cantidad de productos, agrega una nueva y no deja eliminar las que tienen productos', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorAdmin({ 'POST /categorias': () => json({ id: 4, nombre: 'Lácteos', cantidadProductos: 0 }, 201) });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Categorías' }));

      const dialogo = await screen.findByRole('dialog', { name: 'Categorías' });
      expect(await within(dialogo).findByText('11 productos')).toBeInTheDocument();
      expect(within(dialogo).getByText('0 productos')).toBeInTheDocument();
      expect(within(dialogo).getByRole('button', { name: 'Eliminar Bebidas' })).toBeDisabled();
      expect(within(dialogo).getByRole('button', { name: 'Eliminar Panadería' })).toBeEnabled();

      await user.type(within(dialogo).getByLabelText('Nueva categoría'), 'Lácteos');
      await user.click(within(dialogo).getByRole('button', { name: 'Agregar' }));
      await waitFor(() => expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/categorias')?.cuerpo).toEqual({ nombre: 'Lácteos' }));
    });

    it('renombra y elimina, y muestra el error si el nombre ya existe', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorAdmin({
        'PATCH /categorias/3': () => errorApi(409, 'NOMBRE_EN_USO', 'Ya existe'),
        'DELETE /categorias/3': () => sinContenido(),
      });
      renderizar('/catalogo');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Categorías' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Categorías' });

      await user.click(await within(dialogo).findByRole('button', { name: 'Renombrar Panadería' }));
      const campo = within(dialogo).getByLabelText('Nombre de la categoría Panadería');
      await user.clear(campo);
      await user.type(campo, 'Bebidas');
      await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
      expect(await within(dialogo).findByText('Ya existe una categoría con ese nombre')).toBeInTheDocument();

      await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
      await user.click(within(dialogo).getByRole('button', { name: 'Eliminar Panadería' }));
      await waitFor(() => expect(llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/categorias/3')).toBe(true));
    });
  });
});

describe('Catálogo para el comercio', () => {
  const YERBA = productoCatalogo();
  const COCA = productoCatalogo({ id: 2, nombre: 'Coca-Cola 2,25 L', categoriaId: 2, categoriaNombre: 'Bebidas', precio: '24000.00', unidadVenta: 'pack', unidadesPorBulto: 6, disponibilidad: 'ultimas' });
  const LECHE = productoCatalogo({ id: 3, nombre: 'Leche larga vida 1 L', categoriaId: 2, categoriaNombre: 'Bebidas', precio: '22000.00', unidadVenta: 'pack', unidadesPorBulto: 12, disponibilidad: 'sin_stock' });
  const OFERTA = productoCatalogo({ id: 4, nombre: 'Sprite 2,25 L', categoriaId: 2, categoriaNombre: 'Bebidas', precio: '20000.00', precioNormal: '25000.00', ofertaHasta: '2030-05-20', precioNeto: '16528.93' });
  const TODOS = [YERBA, COCA, LECHE, OFERTA];
  const CAMPANA = { clave: 'l:abc', titulo: 'Semana de las gaseosas', imagenUrl: null, descuentoMin: 15, descuentoMax: 20, hasta: '2030-05-20', cantidadProductos: 2, fotos: [] };

  const servidorComercio = (extra: Parameters<typeof instalarServidorFalso>[0] = {}) =>
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_COMERCIO),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /catalogo/secciones': () =>
        json([
          { categoriaId: 1, nombre: 'Yerbas e infusiones', total: 11, productos: [YERBA] },
          { categoriaId: 2, nombre: 'Bebidas', total: 3, productos: [COCA, LECHE, OFERTA] },
        ]),
      'GET /catalogo/campanas': () => json([CAMPANA]),
      'GET /catalogo/etiquetas': () => json([{ id: 7, nombre: 'Arcor', cantidadProductos: 3 }]),
      'GET /catalogo': (_c, _h, consulta) => {
        const buscar = (consulta.get('buscar') ?? '').toLowerCase();
        const categoria = consulta.get('categoriaId');
        const lista = TODOS.filter((p) => (!buscar || p.nombre.toLowerCase().includes(buscar)) && (!categoria || String(p.categoriaId) === categoria) && (consulta.get('ofertas') !== 'true' || p.precioNormal));
        return json(pagina(lista));
      },
      ...extra,
    });

  it('la portada muestra las promociones y una tira de productos por categoría, con «Mostrar todos»', async () => {
    servidorComercio();
    renderizar('/catalogo');
    expect(await screen.findByRole('heading', { level: 1, name: 'Catálogo' })).toBeInTheDocument();
    const promos = await screen.findByRole('region', { name: 'Promociones' });
    expect(within(promos).getByRole('link', { name: 'Promoción: Semana de las gaseosas' })).toHaveAttribute('href', '/catalogo?campana=l%3Aabc');
    expect(within(promos).getByText('−15% a −20%')).toBeInTheDocument();
    const bebidas = await screen.findByRole('region', { name: 'Bebidas' });
    expect(within(bebidas).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Coca-Cola 2,25 L', 'Leche larga vida 1 L', 'Sprite 2,25 L']);
    // Una categoría que ya se ve completa no ofrece «Mostrar todos»; la que tiene más sí.
    expect(within(bebidas).queryByRole('button', { name: 'Mostrar todos los productos de Bebidas' })).not.toBeInTheDocument();
    const yerbas = screen.getByRole('region', { name: 'Yerbas e infusiones' });
    expect(within(yerbas).getByRole('button', { name: 'Mostrar todos los productos de Yerbas e infusiones' })).toBeInTheDocument();
  });

  it('cada tarjeta muestra foto, precio con IVA incluido, presentación y disponibilidad, sin cantidades de stock', async () => {
    servidorComercio();
    renderizar('/catalogo');
    const yerbas = await screen.findByRole('region', { name: 'Yerbas e infusiones' });
    expect(within(yerbas).getByRole('heading', { name: 'Yerba mate Playadito 1 kg' })).toBeInTheDocument();
    expect(within(yerbas).getByText('$62.000')).toBeInTheDocument();
    expect(within(yerbas).getByText('Caja x 10')).toBeInTheDocument();
    const bebidas = screen.getByRole('region', { name: 'Bebidas' });
    expect(within(bebidas).getByText('Últimas unidades')).toBeInTheDocument();
    expect(within(bebidas).getByText('Sin stock')).toBeInTheDocument();
    // El producto en oferta: sello, precio de oferta y el normal tachado.
    expect(within(bebidas).getByText('20% DTO')).toBeInTheDocument();
    expect(within(bebidas).getByLabelText('Precio normal $25.000')).toBeInTheDocument();
    expect(within(bebidas).getByText('$20.000')).toBeInTheDocument();
    // Sin stock no se puede sumar; los demás tienen su «+».
    expect(within(bebidas).queryByRole('button', { name: 'Agregar Leche larga vida 1 L al pedido' })).not.toBeInTheDocument();
    expect(within(bebidas).getByRole('button', { name: 'Agregar Coca-Cola 2,25 L al pedido' })).toBeInTheDocument();
    // No hay ni botones de administración ni números de stock.
    expect(screen.queryByRole('button', { name: 'Nuevo producto' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Stock \d|Mín\./)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/ })).not.toBeInTheDocument();
  });

  it('filtra por categoría con las solapas (y «Todo» vuelve a la portada), y «Mostrar todos» lleva a esa categoría', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    renderizar('/catalogo');
    const grupo = await screen.findByRole('group', { name: 'Categorías' });
    expect(within(grupo).getByRole('button', { name: 'Todo' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(await within(grupo).findByRole('button', { name: 'Bebidas' }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.categoriaId).toBe('2'));
    expect(within(grupo).getByRole('button', { name: 'Bebidas' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(grupo).getByRole('button', { name: 'Todo' })).toHaveAttribute('aria-pressed', 'false');
    const resultados = await screen.findByRole('region', { name: 'Bebidas' });
    expect(await within(resultados).findByText('4 productos'.replace('4', '3'))).toBeInTheDocument();
    expect(within(resultados).getAllByRole('heading', { level: 3 })).toHaveLength(3);

    await user.click(within(grupo).getByRole('button', { name: 'Todo' }));
    expect(await screen.findByRole('region', { name: 'Yerbas e infusiones' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mostrar todos los productos de Yerbas e infusiones' }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.categoriaId).toBe('1'));
  });

  it('busca por texto con un pequeño retraso y muestra cuántos productos encontró', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    renderizar('/catalogo');
    await user.type(await screen.findByLabelText('Buscar en el catálogo'), 'coca');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')).toMatchObject({ buscar: 'coca', pagina: '1' }));
    const resultados = await screen.findByRole('region', { name: 'Resultados para «coca»' });
    expect(await within(resultados).findByText('1 producto')).toBeInTheDocument();
    expect(within(resultados).getByRole('heading', { name: 'Coca-Cola 2,25 L' })).toBeInTheDocument();
    // «Limpiar» saca la búsqueda y vuelve a la portada.
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(await screen.findByRole('region', { name: 'Promociones' })).toBeInTheDocument();
  });

  it('el botón «Promociones» deja solo los productos en oferta; la etiqueta y la promoción también filtran', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    renderizar('/catalogo');
    const boton = await screen.findByRole('button', { name: 'Promociones' });
    expect(boton).toHaveAttribute('aria-pressed', 'false');
    await user.click(boton);
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.ofertas).toBe('true'));
    const ofertas = await screen.findByRole('region', { name: 'Ofertas' });
    expect(await within(ofertas).findAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Promociones', pressed: true })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Etiqueta'), 'Arcor (3)');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.etiquetaId).toBe('7'));
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(await screen.findByRole('region', { name: 'Yerbas e infusiones' })).toBeInTheDocument();
  });

  it('llegando desde una promoción (?campana=) se ven solo sus productos, con su nombre y una forma de quitar el filtro', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorComercio();
    renderizar('/catalogo?campana=l%3Aabc');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/catalogo')?.campana).toBe('l:abc'));
    expect(await screen.findByRole('region', { name: 'Semana de las gaseosas' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar el filtro de promoción' }));
    expect(await screen.findByRole('region', { name: 'Yerbas e infusiones' })).toBeInTheDocument();
  });

  it('al tocar un producto se abre su detalle: precio, sin impuestos, hasta cuándo rige la oferta y productos similares', async () => {
    const user = userEvent.setup();
    servidorComercio();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Ver Sprite 2,25 L' }));
    const detalle = await screen.findByRole('dialog', { name: 'Sprite 2,25 L' });
    expect(within(detalle).getByText('20% DTO')).toBeInTheDocument();
    expect(within(detalle).getByText('Oferta hasta el 20/05/2030')).toBeInTheDocument();
    expect(within(detalle).getByText(/Precio sin impuestos nacionales \$16\.529|Precio sin impuestos nacionales \$16\.528,93/)).toBeInTheDocument();
    const similares = await within(detalle).findByRole('region', { name: 'Productos similares' });
    expect(within(similares).getByRole('heading', { name: 'Coca-Cola 2,25 L' })).toBeInTheDocument();
    expect(within(similares).queryByRole('heading', { name: 'Sprite 2,25 L' })).not.toBeInTheDocument(); // no se repite a sí mismo
    // Desde los similares se pasa a otro producto.
    await user.click(within(similares).getByRole('button', { name: 'Ver Coca-Cola 2,25 L' }));
    expect(await screen.findByRole('dialog', { name: 'Coca-Cola 2,25 L' })).toBeInTheDocument();
  });

  it('un producto sin stock se ve en el detalle pero no se puede agregar', async () => {
    const user = userEvent.setup();
    servidorComercio();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('button', { name: 'Ver Leche larga vida 1 L' }));
    const detalle = await screen.findByRole('dialog', { name: 'Leche larga vida 1 L' });
    expect(within(detalle).getByText('Por ahora no hay stock de este producto.')).toBeInTheDocument();
    expect(within(detalle).queryByRole('button', { name: 'Agregar' })).not.toBeInTheDocument();
  });

  it('muestra un mensaje cuando no hay productos que coincidan', async () => {
    const user = userEvent.setup();
    servidorComercio({ 'GET /catalogo': () => json(pagina([])) });
    renderizar('/catalogo');
    await user.type(await screen.findByLabelText('Buscar en el catálogo'), 'zzz');
    expect(await screen.findByText('No encontramos productos')).toBeInTheDocument();
  });

  it('si el catálogo está vacío lo explica', async () => {
    servidorComercio({ 'GET /catalogo/secciones': () => json([]), 'GET /catalogo/campanas': () => json([]) });
    renderizar('/catalogo');
    expect(await screen.findByText('Todavía no hay productos')).toBeInTheDocument();
  });

  it('el vendedor (puede ver pero no gestionar productos) también ve el catálogo de solo lectura, sin «+» ni panel del pedido', async () => {
    instalarServidorFalso({
      ...rutasConSesion({ ...PERFIL_VENDEDOR, permisos: ['comercios:ver', 'productos:ver', 'pedidos:crear', 'pedidos:ver_todos', 'pedidos:gestionar', 'cuenta:ver_todas', 'reportes:ver'] }),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /catalogo/secciones': () => json([{ categoriaId: 1, nombre: 'Yerbas e infusiones', total: 1, productos: [productoCatalogo()] }]),
      'GET /catalogo/campanas': () => json([]),
      'GET /catalogo/etiquetas': () => json([]),
    });
    renderizar('/catalogo');
    expect(await screen.findByRole('heading', { level: 1, name: 'Catálogo' })).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Yerba mate Playadito 1 kg' });
    expect(screen.queryByRole('button', { name: 'Nuevo producto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Agregar/ })).not.toBeInTheDocument();
  });
});
