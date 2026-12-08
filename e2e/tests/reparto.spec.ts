import { expect, test, type Page } from '@playwright/test';
import { correoDeComercio, entrar } from './ayudantes';

const seguimiento = (p: Page) => p.getByRole('region', { name: 'Seguimiento de la entrega' });

/** Un comercio mira su pedido: recarga y espera el texto que corresponde. */
async function verPedido(p: Page, ruta: string): Promise<void> {
  await p.goto(ruta);
  await expect(p.getByRole('heading', { level: 1, name: /^Pedido #/ })).toBeVisible();
}

test('el recorrido del repartidor se refleja, parada a parada, en el pedido de cada comercio', async ({ browser }) => {
  const reparto = await entrar(browser, 'repartidor@marquez.test');
  const rep = reparto.pagina;
  await rep.goto('/pedidos');
  const lista = rep.getByRole('list', { name: 'Pedidos para repartir' });
  await expect(lista.locator('> li').first()).toBeVisible();

  // Marcar y desmarcar todos; después, solo las tres primeras paradas.
  await rep.getByRole('button', { name: 'Desmarcar todos' }).click();
  await expect(lista.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(rep.getByRole('button', { name: 'Marcar todos' })).toBeVisible();
  const todas = await lista.getByRole('checkbox').count();
  await rep.getByRole('button', { name: 'Marcar todos' }).click();
  await expect(lista.getByRole('checkbox', { checked: true })).toHaveCount(todas);
  await rep.getByRole('button', { name: 'Desmarcar todos' }).click();
  // (la lista se reordena al marcar, por eso se hace click y se espera la cuenta en lugar de usar check())
  for (let i = 0; i < 3; i++) {
    await lista.getByRole('checkbox', { checked: false }).first().click();
    await expect(lista.getByRole('checkbox', { checked: true })).toHaveCount(i + 1);
  }
  await expect(rep.getByRole('button', { name: 'Iniciar recorrido (3)' })).toBeVisible();

  // Las tres paradas, en el orden del recorrido: comercio y pedido de cada una.
  const filas = lista.locator('> li').filter({ has: rep.getByRole('checkbox', { checked: true }) });
  const paradas: { comercio: string; ruta: string }[] = [];
  for (let i = 0; i < 3; i++) {
    const fila = filas.nth(i);
    const comercio = ((await fila.getByRole('checkbox').getAttribute('aria-label')) ?? '').replace(/^Incluir a /, '').replace(/ en el recorrido$/, '');
    const ruta = (await fila.locator('a[href^="/pedidos/"]').first().getAttribute('href')) ?? '';
    paradas.push({ comercio, ruta });
  }
  expect(new Set(paradas.map((p) => p.comercio)).size).toBe(3);

  // Sale a repartir.
  await rep.getByRole('button', { name: 'Iniciar recorrido (3)' }).click();
  await expect(rep.getByText(/Listo, a repartir/)).toBeVisible();

  // Cada comercio ve su pedido: la primera es la próxima y la tercera espera a dos.
  const primero = await entrar(browser, correoDeComercio(paradas[0]!.comercio));
  const tercero = await entrar(browser, correoDeComercio(paradas[2]!.comercio));
  await verPedido(primero.pagina, paradas[0]!.ruta);
  await expect(seguimiento(primero.pagina).getByText('Sos la próxima entrega')).toBeVisible();
  await verPedido(tercero.pagina, paradas[2]!.ruta);
  await expect(seguimiento(tercero.pagina).getByText('Tu pedido está en camino')).toBeVisible();
  await expect(seguimiento(tercero.pagina).getByText('Faltan 2 paradas antes de la tuya.')).toBeVisible();
  // Y no ve a los otros comercios.
  await expect(seguimiento(tercero.pagina)).not.toContainText(paradas[0]!.comercio);

  // El repartidor entrega la primera: al tercero le falta una parada.
  await rep.getByRole('button', { name: /^Marcar como entregado el pedido #/ }).first().click();
  await rep.getByRole('button', { name: 'Sí, entregado' }).click();
  await expect(rep.getByText(/entregado: queda en la cuenta del comercio/)).toBeVisible();
  await verPedido(tercero.pagina, paradas[2]!.ruta);
  await expect(seguimiento(tercero.pagina).getByText('Falta 1 parada antes de la tuya.')).toBeVisible();
  await verPedido(primero.pagina, paradas[0]!.ruta);
  await expect(primero.pagina.getByText('Entregado').first()).toBeVisible();
  await expect(seguimiento(primero.pagina)).toHaveCount(0);

  // Pausa: el pedido del tercero se pone en aviso y lo explica.
  await rep.getByRole('button', { name: 'Pausar recorrido' }).click();
  await expect(rep.getByText(/Recorrido en pausa/)).toBeVisible();
  await verPedido(tercero.pagina, paradas[2]!.ruta);
  await expect(seguimiento(tercero.pagina).getByText('El reparto está en pausa')).toBeVisible();
  await expect(seguimiento(tercero.pagina)).toContainText('retoma en breve');

  // Se termina el recorrido sin entregar: el pedido dice que no sale y por qué.
  await rep.getByRole('button', { name: 'Terminar recorrido' }).click();
  await rep.getByRole('button', { name: 'Sí, terminar' }).click();
  await expect(rep.getByText(/Terminaste el recorrido/)).toBeVisible();
  await verPedido(tercero.pagina, paradas[2]!.ruta);
  await expect(seguimiento(tercero.pagina).getByText('Tu pedido no sale por ahora')).toBeVisible();
  await expect(seguimiento(tercero.pagina)).toContainText('El reparto se detuvo.');

  // El comercio de una parada ajena no puede ver este pedido.
  await tercero.pagina.goto(paradas[0]!.ruta);
  await expect(tercero.pagina.getByRole('heading', { name: 'No encontramos ese pedido' })).toBeVisible();

  for (const s of [reparto, primero, tercero]) await s.contexto.close();
});

test('la lista de pedidos del administrador recuerda la pestaña al abrir un pedido y volver', async ({ browser }) => {
  const { pagina: p, contexto } = await entrar(browser, 'admin@marquez.test');
  await p.goto('/pedidos');
  await p.getByRole('tab', { name: /Preparados/ }).click();
  await expect(p).toHaveURL(/estado=preparado/);
  await p.getByRole('row').nth(1).getByRole('link').first().click();
  await expect(p.getByRole('heading', { level: 1, name: /^Pedido #/ })).toBeVisible();
  await p.getByRole('link', { name: 'Volver a Pedidos' }).click();
  await expect(p.getByRole('tab', { name: /Preparados/, selected: true })).toBeVisible();
  // También con el botón Atrás del navegador.
  await p.getByRole('row').nth(1).getByRole('link').first().click();
  await p.goBack();
  await expect(p.getByRole('tab', { name: /Preparados/, selected: true })).toBeVisible();
  await contexto.close();
});
