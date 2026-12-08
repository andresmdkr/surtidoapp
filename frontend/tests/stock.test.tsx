import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { ALERTAS, MOVIMIENTOS, PRODUCTOS } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length, numero = 1, limite = 25): Pagina<T> => ({ datos, total, pagina: numero, limite });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /stock/alertas': () => json({ datos: ALERTAS, total: ALERTAS.length }),
    'GET /stock/movimientos': () => json(pagina(MOVIMIENTOS)),
    'GET /productos': () => json(pagina(PRODUCTOS, PRODUCTOS.length, 1, 8)),
    ...extra,
  });
}

const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined =>
  llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;

describe('alertas de stock', () => {
  it('muestra la cantidad en el título, en la pestaña y junto a "Stock" en el menú', async () => {
    servidor();
    renderizar('/stock');
    expect(await screen.findByRole('heading', { level: 1, name: 'Stock' })).toBeInTheDocument();
    expect(await screen.findByText('2 productos necesitan reposición.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alertas (2)' })).toHaveAttribute('aria-selected', 'true');
    const enlace = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: /Stock/ });
    expect(await within(enlace).findByLabelText('2 alertas')).toHaveTextContent('2');
  });

  it('sugiere cuánto pedir y explica el ritmo de venta de cada producto', async () => {
    servidor();
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    const filas = (await within(tabla).findAllByRole('row')).slice(1);
    expect(within(filas[0]!).getByText('35 packs')).toBeInTheDocument();
    // Lo urgente (alcanza menos de un día) va en rojo; lo que no tiene ventas, en gris.
    expect(within(filas[0]!).getByText('Vende 2,5 por día · alcanza menos de un día')).toHaveClass('text-error');
    expect(within(filas[1]!).getByText('5 packs')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Sin ventas en 30 días')).toHaveClass('text-apagado');
  });

  it('lista los productos con su estado: sin stock o stock bajo', async () => {
    servidor();
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    const filas = (await within(tabla).findAllByRole('row')).slice(1);
    expect(filas).toHaveLength(2);
    expect(within(filas[0]!).getByText('Coca-Cola 2,25 L')).toBeInTheDocument();
    expect(within(filas[0]!).getByText('Sin stock')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Galletitas Traviata 303 g')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Stock bajo')).toBeInTheDocument();
  });

  it('sin alertas lo dice y no muestra insignia en el menú', async () => {
    servidor({ 'GET /stock/alertas': () => json({ datos: [], total: 0 }) });
    renderizar('/stock');
    expect(await screen.findByText('Sin alertas de stock')).toBeInTheDocument();
    expect(screen.getByText('Todos los productos están por encima de su mínimo.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/alertas$/)).not.toBeInTheDocument();
  });

  it('el comercio no ve la sección de stock', async () => {
    const comercio = { ...PERFIL_ADMIN, rol: 'comercio' as const, permisos: ['productos:ver', 'pedidos:crear', 'pedidos:ver_propios', 'cuenta:ver_propia', 'facturas:ver_propias'] as typeof PERFIL_ADMIN.permisos };
    instalarServidorFalso(rutasConSesion(comercio));
    renderizar('/stock');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });
});

describe('registrar movimientos', () => {
  const RESULTADO = (stockAnterior: number, stockNuevo: number, productoId = 4, nombre = 'Galletitas Traviata 303 g') => ({
    movimientoId: 1,
    productoId,
    stockAnterior,
    stockNuevo,
    bajoMinimo: false,
    cruzoMinimo: false,
    producto: { nombre, stockMinimo: 10 },
  });
  const cuerpoLote = (llamadas: LlamadaRegistrada[]) => llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/stock/movimientos/lote')?.cuerpo;

  it('desde una alerta: abre con el producto cargado, registra el ingreso y avisa el nuevo stock', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'POST /stock/movimientos/lote': () => json({ resultados: [RESULTADO(3, 23)], sinCambios: [] }, 201),
    });
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Galletitas Traviata 303 g' }));

    const dialogo = await screen.findByRole('dialog', { name: 'Registrar movimiento de stock' });
    const lista = within(dialogo).getByRole('list', { name: 'Productos del movimiento' });
    expect(within(lista).getByText('Galletitas Traviata 303 g')).toBeInTheDocument();
    expect(within(lista).getByText(/En el sistema 3 packs \(reservado 1\)/)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Tipo de movimiento')).toHaveValue('ingreso');

    await user.type(within(dialogo).getByLabelText('Cantidad de Galletitas Traviata 303 g'), '20');
    expect(within(lista).getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Pasa de 3 a 23')).toBeInTheDocument();
    // Las cantidades son de packs (la unidad en la que se vende), y se aclara cuántas unidades son.
    expect(within(dialogo).getByText('Cantidad (packs)')).toBeInTheDocument();
    expect(within(lista).getByText('Cada pack trae 12 unidades · 276 unidades en total')).toBeInTheDocument();
    expect(within(dialogo).getByText(/Si un pack trae 6 unidades, ingresar 10 packs son 60 unidades/)).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Motivo u observación'), 'Compra al proveedor');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));

    expect(await screen.findByText('Listo: “Galletitas Traviata 303 g” pasó de 3 a 23.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cuerpoLote(llamadas)).toEqual({ tipo: 'ingreso', motivo: 'Compra al proveedor', lineas: [{ productoId: 4, cantidad: 20 }] });
    // Se vuelven a pedir las alertas para que el menú y la lista se actualicen.
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/stock/alertas').length).toBeGreaterThan(1));
  });

  it('carga varios productos en un solo movimiento (por ejemplo, un camión con mercadería)', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({
      'GET /productos': () => json(pagina(PRODUCTOS, PRODUCTOS.length, 1, 8)),
      'POST /stock/movimientos/lote': () => json({ resultados: [RESULTADO(40, 100, 1, 'Yerba mate Playadito 1 kg'), RESULTADO(8, 68, 2, 'Coca-Cola 2,25 L')], sinCambios: [] }, 201),
    });
    renderizar('/stock');
    await user.click(await screen.findByRole('button', { name: 'Registrar movimiento' }));
    const dialogo = await screen.findByRole('dialog');

    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText('Agregá al menos un producto')).toBeInTheDocument();

    for (const [busqueda, nombre] of [['yerba', /Yerba mate Playadito 1 kg/], ['coca', /Coca-Cola 2,25 L/]] as const) {
      await user.type(within(dialogo).getByLabelText('Agregar producto'), busqueda);
      await waitFor(() => expect(ultimaConsulta(llamadas, '/productos')).toMatchObject({ buscar: busqueda, limite: '8', estado: 'activos' }));
      await user.click(await within(dialogo).findByRole('button', { name: nombre }));
    }
    const lista = within(dialogo).getByRole('list', { name: 'Productos del movimiento' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);

    await user.type(within(dialogo).getByLabelText('Cantidad de Yerba mate Playadito 1 kg'), '60');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar 2 productos' }));
    expect(await within(dialogo).findByText('Escribí una cantidad entera, mayor a cero')).toBeInTheDocument(); // falta la de la Coca
    expect(cuerpoLote(llamadas)).toBeUndefined();

    await user.type(within(dialogo).getByLabelText('Cantidad de Coca-Cola 2,25 L'), '60');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar 2 productos' }));
    expect(await screen.findByText('Listo: registramos el movimiento de 2 productos.')).toBeInTheDocument();
    expect(cuerpoLote(llamadas)).toEqual({
      tipo: 'ingreso',
      lineas: [
        { productoId: 1, cantidad: 60 },
        { productoId: 2, cantidad: 60 },
      ],
    });
  });

  it('un producto se puede quitar de la lista antes de registrar', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Galletitas Traviata 303 g' }));
    const dialogo = await screen.findByRole('dialog');
    await user.click(within(dialogo).getByRole('button', { name: 'Quitar Galletitas Traviata 303 g' }));
    expect(within(dialogo).queryByRole('list', { name: 'Productos del movimiento' })).not.toBeInTheDocument();
    expect(within(dialogo).getByText('Todavía no agregaste productos')).toBeInTheDocument();
  });

  it('un ajuste se hace con el stock contado: exige motivo y calcula la diferencia', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /stock/movimientos/lote': () => json({ resultados: [RESULTADO(3, 5)], sinCambios: [] }, 201) });
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Galletitas Traviata 303 g' }));
    const dialogo = await screen.findByRole('dialog');

    await user.selectOptions(within(dialogo).getByLabelText('Tipo de movimiento'), 'Ajuste de inventario (stock contado)');
    expect(within(dialogo).queryByLabelText('Resta del stock')).not.toBeInTheDocument(); // ya no hay sumar/restar
    const campo = within(dialogo).getByLabelText('Stock contado de Galletitas Traviata 303 g');

    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText('Escribí cuántas unidades hay realmente (0 o más)')).toBeInTheDocument();
    expect(within(dialogo).getByText('Un ajuste necesita un motivo, por ejemplo “inventario físico”')).toBeInTheDocument();

    await user.type(campo, '0');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText('No puede ser menos de lo reservado para pedidos (1)')).toBeInTheDocument();

    await user.clear(campo);
    await user.type(campo, '3');
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Inventario físico');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText(/En ningún producto cambia el stock/)).toBeInTheDocument();
    expect(cuerpoLote(llamadas)).toBeUndefined();

    await user.clear(campo);
    await user.type(campo, '5');
    expect(within(dialogo).getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Pasa de 3 a 5')).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    await screen.findByText(/pasó de 3 a 5/);
    expect(cuerpoLote(llamadas)).toEqual({ tipo: 'ajuste', motivo: 'Inventario físico', lineas: [{ productoId: 4, stockContado: 5 }] });
  });

  it('la corrección permite sumar o restar con signo y queda registrada como ajuste', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'POST /stock/movimientos/lote': () => json({ resultados: [RESULTADO(3, 2)], sinCambios: [] }, 201) });
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Galletitas Traviata 303 g' }));
    const dialogo = await screen.findByRole('dialog');
    await user.selectOptions(within(dialogo).getByLabelText('Tipo de movimiento'), 'Corrección de stock (sumar o restar)');
    const campo = within(dialogo).getByLabelText('Sumar o restar de Galletitas Traviata 303 g');

    await user.type(campo, '-9');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText('No podés restar más de lo que hay (3)')).toBeInTheDocument();
    expect(within(dialogo).getByText('Un ajuste necesita un motivo, por ejemplo “inventario físico”')).toBeInTheDocument();

    await user.clear(campo);
    await user.type(campo, '-1');
    expect(within(dialogo).getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Pasa de 3 a 2')).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Rotura');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    await screen.findByText(/pasó de 3 a 2/);
    expect(cuerpoLote(llamadas)).toEqual({ tipo: 'ajuste', motivo: 'Rotura', lineas: [{ productoId: 4, cantidad: -1 }] });
  });

  it('muestra el aviso del servidor y deja el formulario abierto', async () => {
    const user = userEvent.setup();
    servidor({ 'POST /stock/movimientos/lote': () => errorApi(409, 'STOCK_RESERVADO', 'El stock no puede quedar por debajo de lo reservado para pedidos confirmados (1).') });
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Galletitas Traviata 303 g' }));
    const dialogo = await screen.findByRole('dialog');
    await user.type(within(dialogo).getByLabelText('Cantidad de Galletitas Traviata 303 g'), '3');
    await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialogo).findByText(/por debajo de lo reservado/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('rechaza cantidades que no son enteros positivos', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/stock');
    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    await user.click(await within(tabla).findByRole('button', { name: 'Ingresar mercadería de Coca-Cola 2,25 L' }));
    const dialogo = await screen.findByRole('dialog');
    const campo = within(dialogo).getByLabelText('Cantidad de Coca-Cola 2,25 L');
    for (const valor of ['0', '-5', '2,5', 'abc', '']) {
      await user.clear(campo);
      if (valor) await user.type(campo, valor);
      await user.click(within(dialogo).getByRole('button', { name: 'Registrar' }));
      expect(await within(dialogo).findByText('Escribí una cantidad entera, mayor a cero')).toBeInTheDocument();
    }
    expect(cuerpoLote(llamadas)).toBeUndefined();
  });
});

describe('historial de movimientos', () => {
  async function abrirMovimientos() {
    const user = userEvent.setup();
    const servidorFalso = servidor();
    renderizar('/stock');
    await user.click(await screen.findByRole('tab', { name: 'Movimientos' }));
    const tabla = await screen.findByRole('table', { name: 'Movimientos de stock' });
    await within(tabla).findByText('Compra al proveedor', { exact: false });
    return { user, tabla, ...servidorFalso };
  }

  it('muestra fecha en hora argentina, tipo, cantidad con signo, stock resultante y detalle', async () => {
    const { tabla } = await abrirMovimientos();
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas).toHaveLength(3);

    const ingreso = within(filas[0]!);
    expect(ingreso.getByText('05/10/2026 12:05')).toBeInTheDocument();
    expect(ingreso.getByText('Ingreso')).toBeInTheDocument();
    expect(ingreso.getByText('+24')).toBeInTheDocument();
    expect(ingreso.getByText(/Compra al proveedor · por Martín Rojas/)).toBeInTheDocument();

    const egreso = within(filas[1]!);
    expect(egreso.getByText('Entrega de pedido')).toBeInTheDocument();
    expect(egreso.getByText('-3')).toBeInTheDocument();
    expect(egreso.getByText(/Pedido #1234/)).toBeInTheDocument();
    expect(within(filas[2]!).getByText('Ajuste')).toBeInTheDocument();
  });

  it('filtra por tipo, texto y fechas', async () => {
    const { user, llamadas } = await abrirMovimientos();
    await user.selectOptions(screen.getByLabelText('Tipo'), 'Devolución');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/movimientos')?.tipo).toBe('devolucion'));

    await user.type(screen.getByLabelText('Buscar producto'), 'coca');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/movimientos')?.buscar).toBe('coca'));

    await user.type(screen.getByLabelText('Desde'), '2026-10-01');
    await user.type(screen.getByLabelText('Hasta'), '2026-10-05');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/movimientos')).toMatchObject({ desde: '2026-10-01', hasta: '2026-10-05', tipo: 'devolucion', buscar: 'coca', pagina: '1' }));
  });

  it('avisa si el rango de fechas está invertido', async () => {
    const { user } = await abrirMovimientos();
    await user.type(screen.getByLabelText('Desde'), '2026-10-10');
    await user.type(screen.getByLabelText('Hasta'), '2026-10-01');
    expect(await screen.findByText(/posterior a “hasta”/)).toBeInTheDocument();
  });
});

describe('existencias y rotación', () => {
  const existencia = (extra: Record<string, unknown>) => ({ id: 1, codigo: 'YER-001', nombre: 'Yerba mate Playadito 1 kg', categoriaId: 1, categoriaNombre: 'Yerbas e infusiones', stock: 40, stockReservado: 2, disponible: 38, stockMinimo: 5, unidadVenta: 'caja', unidadesPorBulto: 10, sinStock: false, bajoMinimo: false, ventaDiaria: 0.1, diasDeStock: 380, vendido90: 9, rotacion: 'baja', diasDeCobertura: 380, valor: '1500000.00', ...extra });
  const RESUMEN = { productos: 3, valorTotal: '2500000.00', sinStock: 1, stockBajo: 0, bajaRotacion: 2, sinVentas: 1, valorBajaRotacion: '1800000.00' };
  const LISTA = [
    existencia({}),
    existencia({ id: 2, codigo: 'FER-001', nombre: 'Fernet Branca 750 ml', categoriaNombre: 'Bebidas', stock: 6, stockReservado: 0, disponible: 6, ventaDiaria: 0, diasDeStock: null, vendido90: 0, rotacion: 'sin_ventas', diasDeCobertura: null, valor: '300000.00' }),
    existencia({ id: 3, codigo: 'COC-001', nombre: 'Coca-Cola 2,25 L', categoriaNombre: 'Bebidas', stock: 0, disponible: 0, sinStock: true, bajoMinimo: true, ventaDiaria: 2, diasDeStock: 0, vendido90: 180, rotacion: 'normal', diasDeCobertura: 0, valor: '0.00' }),
  ];
  const conExistencias = () => servidor({ 'GET /stock/existencias': () => json({ ...pagina(LISTA), resumen: RESUMEN }), 'GET /categorias': () => json([{ id: 1, nombre: 'Yerbas e infusiones' }, { id: 2, nombre: 'Bebidas' }]) });

  it('en la pestaña Existencias se ve cuánto hay de cada producto, a qué ritmo se vende y su rotación', async () => {
    const user = userEvent.setup();
    conExistencias();
    renderizar('/stock');
    await user.click(await screen.findByRole('tab', { name: 'Existencias' }));
    const tabla = await screen.findByRole('table', { name: 'Existencias' });
    const filas = within(tabla).getAllByRole('row').slice(1);
    // Se vende poco y hay para más de un año: baja rotación. Lo vendido y lo que alcanza salen de los mismos 90 días.
    expect(within(filas[0]!).getByText('Baja rotación')).toBeInTheDocument();
    expect(within(filas[0]!).getByText('9 cajas')).toBeInTheDocument();
    expect(within(filas[0]!).getByText('más de un año')).toBeInTheDocument();
    expect(within(filas[1]!).getAllByText('—').length).toBeGreaterThan(0);
    // No se vendió nada y hay stock: parado (rojo).
    expect(within(filas[1]!).getByText('Sin ventas')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Stock parado')).toHaveClass('text-error');
    // Sin stock: el número va en rojo.
    expect(within(filas[2]!).getAllByText('0')[0]).toHaveClass('text-error');
    // Tarjetas resumen.
    expect(screen.getByText('Productos activos')).toBeInTheDocument();
    expect(screen.getByText(/\$1\.800\.000 parados: pedí menos/)).toBeInTheDocument();
  });

  it('se busca por nombre o código y se filtra por estado, categoría y orden (también tocando las tarjetas)', async () => {
    const user = userEvent.setup();
    const { llamadas } = conExistencias();
    renderizar('/stock');
    await user.click(await screen.findByRole('tab', { name: 'Existencias' }));
    await screen.findByRole('table', { name: 'Existencias' });

    await user.type(screen.getByRole('searchbox', { name: 'Buscar producto' }), 'yerba');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/existencias')).toMatchObject({ buscar: 'yerba' }));

    await user.click(screen.getByRole('button', { name: /Baja rotación/ }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/existencias')).toMatchObject({ estado: 'baja_rotacion' }));
    expect(screen.getByRole('button', { name: /Baja rotación/ })).toHaveAttribute('aria-pressed', 'true');
    // Tocar de nuevo la misma tarjeta saca el filtro (ya estaba en caché: no hace falta volver a pedirlo).
    await user.click(screen.getByRole('button', { name: /Baja rotación/ }));
    expect(screen.getByRole('button', { name: /Baja rotación/ })).toHaveAttribute('aria-pressed', 'false');

    await user.selectOptions(screen.getByLabelText('Categoría'), '2');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/existencias')).toMatchObject({ categoriaId: '2' }));
    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'rotacion');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/stock/existencias')).toMatchObject({ orden: 'rotacion' }));
  });
});

describe('cuánto alcanza el stock, en palabras', () => {
  it('los alcances largos se leen en años en vez de cientos de días', async () => {
    const { describirAlcance } = await import('../src/paginas/stock/ExistenciasStock');
    expect(describirAlcance(0)).toBe('menos de 1 día');
    expect(describirAlcance(1)).toBe('1 día');
    expect(describirAlcance(45)).toBe('45 días');
    expect(describirAlcance(400)).toBe('más de un año');
    expect(describirAlcance(990)).toBe('más de 2 años');
  });
});
