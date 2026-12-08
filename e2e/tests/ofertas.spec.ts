import { expect, test } from '@playwright/test';
import { correoDeComercio, entrar } from './ayudantes';

test('una oferta creada por el administrador la ve el comercio con el precio normal y el de oferta, y su pedido sale con el de oferta', async ({ browser }) => {
  const admin = await entrar(browser, 'admin@marquez.test');
  const a = admin.pagina;

  // El administrador pone «Agua Villavicencio sin gas 2 L» en oferta con un 20% de descuento, en la pantalla de nueva promoción.
  await a.goto('/promociones');
  await expect(a.getByRole('heading', { level: 1, name: 'Promociones' })).toBeVisible();
  await a.getByRole('button', { name: 'Nueva promoción' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Nueva promoción' })).toBeVisible();
  await a.getByLabel('Buscar productos').fill('Villavicencio');
  await a.getByRole('checkbox', { name: 'Elegir Agua Villavicencio sin gas 2 L' }).check();
  await a.getByLabel('Descuento (%)').fill('20');
  await expect(a.getByLabel('o precio de oferta')).not.toHaveValue('');
  await a.getByRole('button', { name: 'Crear promoción' }).click();
  await expect(a.getByText(/Listo: Agua Villavicencio sin gas 2 L en oferta/)).toBeVisible();
  const tarjeta = a.getByRole('list', { name: 'Promociones' }).getByRole('listitem').filter({ hasText: 'Agua Villavicencio sin gas 2 L' });
  await expect(tarjeta).toContainText('Vigente');

  // Un comercio ve el producto en «Ofertas»: normal tachado, de oferta y el descuento.
  const comercio = await entrar(browser, correoDeComercio('Maxikiosco El Parral'));
  const c = comercio.pagina;
  await c.goto('/ofertas');
  await expect(c.getByRole('heading', { level: 1, name: 'Catálogo' }).or(c.getByRole('heading', { level: 1, name: 'Ofertas' })).first()).toBeVisible();
  const oferta = c.getByRole('region', { name: 'Ofertas' }).getByRole('listitem').filter({ hasText: 'Agua Villavicencio sin gas 2 L' });
  await expect(oferta.getByLabel(/^Precio normal/)).toBeVisible();
  await expect(oferta.getByText('20% DTO')).toBeVisible();
  const importe = (texto: string): { texto: string; pesos: number } => {
    const [texto$] = texto.match(/\$[\d.]+/) ?? [''];
    return { texto: texto$, pesos: Number(texto$.replace(/\D/g, '')) };
  };
  const normal = importe(await oferta.locator('s').first().innerText());
  const enOferta = importe(await oferta.locator('span', { hasText: /^Precio de oferta/ }).first().innerText());
  expect(enOferta.pesos).toBeGreaterThan(0);
  expect(enOferta.pesos).toBe(Math.round(normal.pesos * 0.8));

  // Lo agrega y envía el pedido: la línea queda con el precio de oferta.
  await oferta.getByRole('button', { name: 'Agregar Agua Villavicencio sin gas 2 L al pedido' }).click();
  await c.getByRole('link', { name: 'Revisar y enviar' }).first().click();
  await expect(c.getByText(enOferta.texto).first()).toBeVisible();
  await c.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(c.getByRole('heading', { level: 1, name: /^Pedido #/ })).toBeVisible();
  await expect(c.getByText(enOferta.texto).first()).toBeVisible();

  // El administrador pausa la oferta: el comercio ya no la ve.
  await a.getByRole('button', { name: 'Pausar la oferta de Agua Villavicencio sin gas 2 L' }).click();
  await expect(a.getByText(/Pausamos la oferta de Agua Villavicencio sin gas 2 L/)).toBeVisible();
  await c.goto('/ofertas');
  await expect(c.getByRole('button', { name: 'Promociones', pressed: true })).toBeVisible();
  await expect(c.getByRole('button', { name: 'Ver Agua Villavicencio sin gas 2 L' })).toHaveCount(0);

  for (const s of [admin, comercio]) await s.contexto.close();
});

test('una promoción de varios productos (todos los «Fideos») se arma de una vez, el comercio la ve en su inicio y el administrador la pausa entera', async ({ browser }) => {
  const admin = await entrar(browser, 'admin@marquez.test');
  const a = admin.pagina;
  await a.goto('/promociones/nueva');
  await a.getByLabel('Buscar productos').fill('Fideos');
  await expect(a.getByText('2 productos con estos filtros')).toBeVisible();
  await a.getByRole('button', { name: 'Elegir los 2' }).click();
  await expect(a.getByText('2 elegidos')).toBeVisible();
  await a.getByRole('button', { name: '20%' }).click();
  await expect(a.getByRole('button', { name: '20%' })).toHaveAttribute('aria-pressed', 'true');
  await a.getByLabel('Nombre de la promoción', { exact: true }).fill('Semana de los fideos');
  await a.getByRole('button', { name: 'Crear promoción' }).click();
  await expect(a.getByText(/Listo: 2 productos en oferta/)).toBeVisible();
  const tarjeta = a.getByRole('list', { name: 'Promociones' }).getByRole('listitem').filter({ hasText: 'Semana de los fideos' });
  await expect(tarjeta).toContainText('2 productos con el mismo descuento');
  await expect(tarjeta.getByLabel('20 por ciento de descuento')).toBeVisible();

  // El comercio ve la promoción en su inicio y, al tocarla, los dos fideos.
  const comercio = await entrar(browser, correoDeComercio('Maxikiosco El Parral'));
  const c = comercio.pagina;
  await c.goto('/');
  await c.getByRole('link', { name: 'Promoción: Semana de los fideos' }).click();
  const productos = c.getByRole('region', { name: 'Semana de los fideos' });
  await expect(productos.getByRole('heading', { name: /Fideos Matarazzo/ })).toBeVisible();
  await expect(productos.getByRole('heading', { name: /Fideos Lucchetti/ })).toBeVisible();
  await expect(productos.getByText('20% DTO')).toHaveCount(2);

  // Pausar la promoción pausa los dos a la vez.
  await tarjeta.getByRole('button', { name: 'Pausar la promoción Semana de los fideos' }).click();
  await expect(a.getByText(/Pausamos la promoción «Semana de los fideos»/)).toBeVisible();
  await c.goto('/');
  await expect(c.getByRole('link', { name: 'Promoción: Semana de los fideos' })).toHaveCount(0);

  for (const s of [admin, comercio]) await s.contexto.close();
});

test('una etiqueta agrupa productos: se crea, se le ponen productos y la promoción se arma con todos los de la etiqueta', async ({ browser }) => {
  const admin = await entrar(browser, 'admin@marquez.test');
  const a = admin.pagina;

  // Crea la etiqueta y le pone un producto (por nombre).
  await a.goto('/catalogo');
  await a.getByRole('button', { name: 'Etiquetas' }).click();
  const gestor = a.getByRole('dialog', { name: 'Etiquetas' });
  await gestor.getByLabel('Nueva etiqueta').fill('Limpieza del hogar');
  await gestor.getByRole('button', { name: 'Agregar' }).click();
  await expect(gestor.getByRole('region', { name: 'Productos de Limpieza del hogar' })).toBeVisible(); // se abre sola
  await gestor.getByLabel(/Por nombre o marca/).fill('Lavandina');
  await gestor.getByRole('button', { name: 'Agregar todos' }).click();
  await expect(gestor.getByText(/Le pusimos la etiqueta a 1 producto/)).toBeVisible();
  await expect(gestor.getByRole('region', { name: 'Productos de Limpieza del hogar' })).toContainText('Lavandina');
  await gestor.getByRole('button', { name: 'Etiquetas', exact: true }).click();
  await expect(gestor.getByRole('list', { name: 'Etiquetas' })).toContainText('Limpieza del hogar');
  await expect(gestor.getByRole('list', { name: 'Etiquetas' }).getByRole('listitem').filter({ hasText: 'Limpieza del hogar' })).toContainText('(1)');
  await a.keyboard.press('Escape');

  // El producto muestra su etiqueta en el catálogo.
  await a.getByLabel('Buscar producto').fill('Lavandina');
  await expect(a.getByRole('table', { name: 'Productos' })).toContainText('#Limpieza del hogar');

  // La promoción se arma con todos los de la etiqueta (se ve cuántos son).
  await a.goto('/promociones/nueva');
  await a.getByRole('group', { name: 'Etiquetas' }).getByRole('button', { name: 'Limpieza del hogar (1)' }).click();
  await expect(a.getByText('1 producto con estos filtros')).toBeVisible();
  await a.getByRole('button', { name: 'Elegir los 1' }).click();
  await a.getByRole('button', { name: '10%' }).click();
  await a.getByLabel('Nombre de la promoción', { exact: true }).fill('Limpieza al 10');
  await a.getByRole('button', { name: 'Crear promoción' }).click();
  await expect(a.getByText(/Listo: .*Lavandina.* en oferta/)).toBeVisible();

  // El comercio ve el producto en oferta.
  const comercio = await entrar(browser, correoDeComercio('Maxikiosco El Parral'));
  await comercio.pagina.goto('/ofertas');
  await expect(comercio.pagina.getByRole('region', { name: 'Ofertas' }).getByRole('listitem').filter({ hasText: 'Lavandina' }).getByText('10% DTO')).toBeVisible();

  for (const s of [admin, comercio]) await s.contexto.close();
});

test('el comercio ve en su inicio la promoción con afiche, recorre el catálogo con tarjetas y detalle, y «Mis pedidos» abre en «Todos»', async ({ browser }) => {
  const comercio = await entrar(browser, correoDeComercio('Maxikiosco El Parral'));
  const c = comercio.pagina;

  // La promoción de la demo trae su afiche.
  await c.goto('/');
  const promo = c.getByRole('link', { name: 'Promoción: Semana de las gaseosas' });
  await expect(promo).toBeVisible();
  const afiche = promo.locator('img').first();
  await expect(afiche).toBeVisible();
  await expect.poll(() => afiche.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await promo.click();
  const productos = c.getByRole('region', { name: 'Semana de las gaseosas' });
  await expect(productos.getByRole('heading', { level: 3 })).toHaveCount(3);

  // Toca un producto: el detalle muestra el precio sin impuestos y se agrega desde ahí.
  await productos.getByRole('button', { name: /^Ver / }).first().click();
  const detalle = c.getByRole('dialog');
  await expect(detalle.getByText(/Precio sin impuestos nacionales/)).toBeVisible();
  await detalle.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(c.getByRole('button', { name: /^Sumar uno a / }).first()).toBeVisible();

  // En la portada del catálogo hay una tira por categoría.
  await c.goto('/catalogo');
  await expect(c.getByRole('group', { name: 'Categorías' })).toBeVisible();
  expect(await c.getByRole('region').count()).toBeGreaterThan(3);

  // «Mis pedidos» abre en «Todos», que es la primera pestaña.
  await c.goto('/pedidos');
  await expect(c.getByRole('tab', { name: 'Todos', selected: true })).toBeVisible();
  const pestanas = await c.getByRole('tab').allInnerTexts();
  expect(pestanas[0]).toBe('Todos');

  await comercio.contexto.close();
});
