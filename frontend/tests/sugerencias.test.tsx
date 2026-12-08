import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PedidoSugerido } from '../src/api/catalogo';
import { CATEGORIAS, productoCatalogo } from './datos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, rutasConSesion } from './servidor-falso';

const YERBA = productoCatalogo({ id: 1, nombre: 'Yerba mate Playadito 1 kg', precio: '1210.00' });
const GALLETITAS = productoCatalogo({ id: 2, nombre: 'Galletitas Traviata 303 g', precio: '1500.00' });
const COCA = productoCatalogo({ id: 3, nombre: 'Coca-Cola 2,25 L', precio: '4000.00' });
const ALFAJOR = productoCatalogo({ id: 4, nombre: 'Alfajor Guaymallén x 24', precio: '9000.00' });

const SUGERIDO: PedidoSugerido = {
  pedidosAnalizados: 8,
  faltaHistoria: false,
  sugerencias: [
    { producto: YERBA, cantidad: 6, motivo: 'Lo pedís cada 7 días · el último fue hace 8 días' },
    { producto: GALLETITAS, cantidad: 2, motivo: 'Lo pedís cada 14 días · el último fue hace 12 días' },
    { producto: COCA, cantidad: 12, motivo: 'Lo pedís cada 10 días · el último fue hace 9 días' },
    { producto: ALFAJOR, cantidad: 1, motivo: 'Lo pedís cada 5 días · el último fue hace 5 días' },
  ],
};

function servidor(sugerido: PedidoSugerido | null = SUGERIDO, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_COMERCIO),
    'GET /categorias': () => json(CATEGORIAS),
    'GET /catalogo': () => json({ datos: [], total: 0, pagina: 1, limite: 24 }),
    'GET /catalogo/secciones': () => json([{ categoriaId: 1, nombre: 'Almacén', total: 1, productos: [YERBA] }]),
    'GET /catalogo/campanas': () => json([]),
    'GET /catalogo/etiquetas': () => json([]),
    'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 3 }),
    ...(sugerido ? { 'GET /sugerencias/pedido': () => json(sugerido) } : {}),
    ...extra,
  });
}

describe('tu pedido de siempre', () => {
  it('en el catálogo muestra lo que suele pedir con la cantidad y el motivo; se suma de a uno o todo junto', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/catalogo');
    const seccion = await screen.findByRole('region', { name: 'Tu pedido de siempre' });
    // Se ven los primeros 5 (acá son 4) con su motivo.
    expect(within(seccion).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(within(seccion).getByText('Lo pedís cada 7 días · el último fue hace 8 días')).toBeInTheDocument();

    // De a uno: suma la cantidad de siempre y pasa a ser un contador.
    await user.click(within(seccion).getByRole('button', { name: 'Sumar 6 de Yerba mate Playadito 1 kg (lo de siempre)' }));
    expect(within(seccion).getByRole('textbox', { name: 'Cantidad de Yerba mate Playadito 1 kg' })).toHaveValue('6');
    expect(screen.getByRole('link', { name: 'Mi pedido (1)' })).toBeInTheDocument();

    // Todo junto: agrega lo que falta (los otros 3) con su cantidad habitual.
    const todo = within(seccion).getByRole('button', { name: 'Agregar los 3 productos sugeridos al pedido' });
    expect(todo).toHaveTextContent('$60.000'); // lo que falta: 2×1.500 + 12×4.000 + 1×9.000
    await user.click(todo);
    expect(within(seccion).getByRole('textbox', { name: 'Cantidad de Coca-Cola 2,25 L' })).toHaveValue('12');
    expect(screen.getByRole('link', { name: 'Mi pedido (4)' })).toBeInTheDocument();
    expect(within(seccion).getByText('Ya está todo en tu pedido')).toBeInTheDocument();
  });

  it('con muchos productos muestra los primeros y «Ver los N» muestra el resto', async () => {
    const user = userEvent.setup();
    const muchos = Array.from({ length: 7 }, (_, i) => ({ producto: productoCatalogo({ id: 100 + i, nombre: `Producto ${i + 1}` }), cantidad: 1, motivo: 'Lo pedís cada 7 días · el último fue hace 7 días' }));
    servidor({ pedidosAnalizados: 9, faltaHistoria: false, sugerencias: muchos });
    renderizar('/catalogo');
    const seccion = await screen.findByRole('region', { name: 'Tu pedido de siempre' });
    expect(within(seccion).getAllByRole('listitem')).toHaveLength(5);
    await user.click(within(seccion).getByRole('button', { name: 'Ver los 7' }));
    expect(within(seccion).getAllByRole('listitem')).toHaveLength(7);
  });

  it('en el inicio muestra los primeros 3 y lleva al catálogo', async () => {
    servidor();
    renderizar('/');
    const seccion = await screen.findByRole('region', { name: 'Tu pedido de siempre' });
    expect(within(seccion).getAllByRole('listitem')).toHaveLength(3);
    expect(within(seccion).getByRole('link', { name: 'Ver y ajustar en el catálogo →' })).toHaveAttribute('href', '/catalogo');
  });

  it('si todavía no hay historia suficiente o no hay nada que sugerir, no aparece', async () => {
    servidor({ pedidosAnalizados: 1, faltaHistoria: true, sugerencias: [] });
    renderizar('/catalogo');
    await screen.findByRole('region', { name: 'Almacén' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Tu pedido de siempre' })).not.toBeInTheDocument());
  });

  it('el personal no lo ve ni lo pide', async () => {
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /pedidos/contadores': () => json({}),
      'GET /categorias': () => json(CATEGORIAS),
      'GET /catalogo/secciones': () => json([{ categoriaId: 1, nombre: 'Almacén', total: 1, productos: [YERBA] }]),
      'GET /catalogo/campanas': () => json([]),
      'GET /catalogo/etiquetas': () => json([]),
    });
    renderizar('/catalogo');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: 'Tu pedido de siempre' })).not.toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/sugerencias/pedido')).toBe(false);
  });
});
