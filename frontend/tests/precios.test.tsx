import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { calcularPrecioNuevo, describirAjuste, normalizarPrecio, parsearNumero, variacionPorcentual } from '../src/utilidades/precios';
import { CATEGORIAS, producto } from './datos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_VENDEDOR, rutasConSesion } from './servidor-falso';

const pagina = <T,>(datos: T[]): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite: 100 });

const YERBA = producto({ id: 1, nombre: 'Yerba mate Playadito 1 kg', precio: '62000.00', categoriaId: 1, categoriaNombre: 'Yerbas e infusiones' });
const COCA = producto({ id: 2, nombre: 'Coca-Cola 2,25 L', precio: '24000.00', categoriaId: 2, categoriaNombre: 'Bebidas', unidadVenta: 'pack', unidadesPorBulto: 6 });
const AGUA = producto({ id: 3, nombre: 'Agua sin gas 2 L', precio: '9333.00', categoriaId: 2, categoriaNombre: 'Bebidas', unidadVenta: 'pack', unidadesPorBulto: 6 });

describe('cálculo de precios nuevos', () => {
  const sinRedondeo = { paso: 0, sentido: 'cercano' as const };

  it('aplica un porcentaje, un monto fijo o una baja', () => {
    expect(calcularPrecioNuevo('1000.00', { modo: 'aumentar_pct', valor: 10 }, sinRedondeo)).toBe('1100.00');
    expect(calcularPrecioNuevo('1000.00', { modo: 'bajar_pct', valor: 12.5 }, sinRedondeo)).toBe('875.00');
    expect(calcularPrecioNuevo('1000.00', { modo: 'sumar', valor: 150 }, sinRedondeo)).toBe('1150.00');
    expect(calcularPrecioNuevo('1000.00', { modo: 'restar', valor: 150 }, sinRedondeo)).toBe('850.00');
    expect(calcularPrecioNuevo('9333.00', { modo: 'aumentar_pct', valor: 7 }, sinRedondeo)).toBe('9986.31');
  });

  it('redondea al más cercano, hacia arriba o hacia abajo', () => {
    const ajuste = { modo: 'aumentar_pct' as const, valor: 10 };
    expect(calcularPrecioNuevo('9333.00', ajuste, { paso: 100, sentido: 'cercano' })).toBe('10300.00'); // 10266,30 → 10300
    expect(calcularPrecioNuevo('9333.00', ajuste, { paso: 100, sentido: 'arriba' })).toBe('10300.00');
    expect(calcularPrecioNuevo('9333.00', ajuste, { paso: 100, sentido: 'abajo' })).toBe('10200.00');
    expect(calcularPrecioNuevo('62000.00', ajuste, { paso: 1000, sentido: 'cercano' })).toBe('68000.00'); // 68200 → 68000
    expect(calcularPrecioNuevo('62000.00', ajuste, { paso: 500, sentido: 'arriba' })).toBe('68500.00');
    expect(calcularPrecioNuevo('1000.00', { modo: 'aumentar_pct', valor: 5 }, { paso: 50, sentido: 'cercano' })).toBe('1050.00');
  });

  it('nunca da un precio negativo y entiende lo que escribe una persona', () => {
    expect(calcularPrecioNuevo('100.00', { modo: 'restar', valor: 500 }, sinRedondeo)).toBe('0.00');
    expect(parsearNumero('12,5')).toBe(12.5);
    expect(parsearNumero('abc')).toBeNull();
    expect(parsearNumero('-3')).toBeNull();
    expect(normalizarPrecio('1500')).toBe('1500.00');
    expect(normalizarPrecio('1500,5')).toBe('1500.50');
    expect(normalizarPrecio('0')).toBeNull();
    expect(normalizarPrecio('12,345')).toBeNull();
    expect(normalizarPrecio('')).toBeNull();
    expect(variacionPorcentual('1000.00', '1100.00')).toBeCloseTo(10);
    expect(describirAjuste({ modo: 'aumentar_pct', valor: 10 }, { paso: 100, sentido: 'arriba' })).toBe('Aumento 10 % · redondeo a $100 hacia arriba');
  });
});

describe('pantalla de actualización de precios', () => {
  function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
    return instalarServidorFalso({
      ...rutasConSesion(perfil),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /productos': () => json(pagina([YERBA, COCA, AGUA])),
      ...extra,
    });
  }

  it('desde el catálogo se llega a la pantalla de actualización', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo');
    await user.click(await screen.findByRole('link', { name: 'Actualizar precios' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Actualizar precios' })).toBeInTheDocument();
  });

  it('aumenta todos con un porcentaje y redondeo, permite corregir uno a mano y aplica recién al confirmar', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'POST /productos/precios': () => json({ actualizados: 3, sinCambios: 0 }) });
    renderizar('/catalogo/precios');
    await screen.findByText('3 productos activos');

    await user.type(screen.getByLabelText('Porcentaje (%)'), '10');
    await user.selectOptions(screen.getByLabelText('Redondear a'), '100');
    await user.selectOptions(screen.getByLabelText('Redondeo'), 'arriba');

    // Vista previa con los precios calculados: 62000→68200→68200; 24000→26400→26400; 9333→10266,3→10300.
    expect(screen.getByLabelText('Precio nuevo de Yerba mate Playadito 1 kg')).toHaveValue('68200,00');
    expect(screen.getByLabelText('Precio nuevo de Coca-Cola 2,25 L')).toHaveValue('26400,00');
    expect(screen.getByLabelText('Precio nuevo de Agua sin gas 2 L')).toHaveValue('10300,00');
    expect(document.body).toHaveTextContent(/3 de 3 productos cambian/);

    // Un precio que no gusta se corrige a mano.
    const coca = screen.getByLabelText('Precio nuevo de Coca-Cola 2,25 L');
    await user.clear(coca);
    await user.type(coca, '26000');

    // Todavía no se guardó nada.
    expect(api.llamadas.some((l) => l.ruta === '/productos/precios')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Revisar y confirmar' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Aplicar los precios nuevos?' });
    expect(api.llamadas.some((l) => l.ruta === '/productos/precios')).toBe(false);
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, aplicar los precios' }));

    expect(await screen.findByText(/actualizamos el precio de 3 productos/)).toBeInTheDocument();
    const envio = api.llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/productos/precios')!;
    expect(envio.cuerpo).toEqual({
      cambios: [
        { productoId: 1, precio: '68200.00' },
        { productoId: 2, precio: '26000.00' },
        { productoId: 3, precio: '10300.00' },
      ],
      descripcion: 'Aumento 10 % · redondeo a $100 hacia arriba',
    });
  });

  it('por categoría solo toca los productos de las categorías marcadas', async () => {
    const user = userEvent.setup();
    const api = servidor({ 'POST /productos/precios': () => json({ actualizados: 2, sinCambios: 0 }) });
    renderizar('/catalogo/precios');
    await screen.findByText('3 productos activos');
    await user.click(screen.getByRole('radio', { name: 'Por categoría' }));
    await user.click(screen.getByRole('checkbox', { name: /Bebidas/ }));
    await user.type(screen.getByLabelText('Porcentaje (%)'), '5');

    const lista = screen.getByRole('list', { name: 'Precios nuevos' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
    expect(within(lista).queryByText('Yerba mate Playadito 1 kg')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Revisar y confirmar' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sí, aplicar los precios' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.ruta === '/productos/precios')).toBe(true));
    const cuerpo = api.llamadas.find((l) => l.ruta === '/productos/precios')!.cuerpo as { cambios: { productoId: number }[] };
    expect(cuerpo.cambios.map((c) => c.productoId)).toEqual([2, 3]);
  });

  it('eligiendo productos a mano, aplica solo a los marcados', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo/precios');
    await screen.findByText('3 productos activos');
    await user.click(screen.getByRole('radio', { name: 'Elegir productos' }));
    await user.type(screen.getByLabelText('Buscar producto para agregar'), 'agua');
    await user.click(screen.getByRole('checkbox', { name: /Agua sin gas 2 L/ }));
    await user.selectOptions(screen.getByLabelText('Qué querés hacer'), 'sumar');
    await user.type(screen.getByLabelText('Monto en pesos ($)'), '500');
    expect(screen.getByLabelText('Precio nuevo de Agua sin gas 2 L')).toHaveValue('9833,00');
    expect(screen.queryByLabelText('Precio nuevo de Coca-Cola 2,25 L')).not.toBeInTheDocument();
  });

  it('no deja confirmar si no hay cambios o si un precio está mal escrito', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo/precios');
    await screen.findByText('3 productos activos');
    const confirmar = screen.getByRole('button', { name: 'Revisar y confirmar' });
    expect(confirmar).toBeDisabled();
    await user.type(screen.getByLabelText('Porcentaje (%)'), '10');
    expect(confirmar).toBeEnabled();
    const yerba = screen.getByLabelText('Precio nuevo de Yerba mate Playadito 1 kg');
    await user.clear(yerba);
    await user.type(yerba, 'cien');
    expect(confirmar).toBeDisabled();
    expect(screen.getByText(/Hay 1 precio para revisar/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Volver al precio calculado de Yerba mate Playadito 1 kg' }));
    expect(confirmar).toBeEnabled();
  });

  it('el vendedor no accede a la pantalla', async () => {
    servidor({}, PERFIL_VENDEDOR);
    renderizar('/catalogo/precios');
    expect(await screen.findByText(/No tenés acceso a esta sección/)).toBeInTheDocument();
  });
});
