import { expect, test } from '@playwright/test';
import { correoDeComercio, entrar } from './ayudantes';

test('el administrador factura un pedido, ve el «Ver PDF» en el aviso, anula la factura con su nota de crédito y el pedido vuelve a «Por facturar»', async ({ browser }) => {
  const admin = await entrar(browser, 'admin@marquez.test');
  const a = admin.pagina;
  await a.goto('/facturacion');
  await expect(a.getByRole('heading', { level: 1, name: 'Facturación' })).toBeVisible();

  // Emite la factura del primer pedido por facturar: el aviso trae a la derecha «Ver PDF».
  const pendientes = a.getByRole('list', { name: 'Pedidos por facturar' });
  const primero = pendientes.getByRole('listitem').first();
  const titulo = (await primero.getByRole('link').first().innerText()).trim(); // «Pedido #N · Comercio»
  const numeroPedido = titulo.match(/#(\d+)/)![1]!;
  await primero.getByRole('button', { name: /Emitir factura del pedido/ }).click();
  const aviso = a.getByText(/Factura [ABC] \d{4}-\d{8} emitida\./).locator('xpath=ancestor::*[@role="status"][1]');
  await expect(aviso).toBeVisible();
  await expect(aviso.getByRole('button', { name: /Ver el PDF de la factura/ })).toBeVisible();
  const numeroFactura = (await aviso.innerText()).match(/\d{4}-\d{8}/)![0];

  // La anula desde «Emitidas»: pide el motivo y emite la nota de crédito.
  await a.getByRole('tab', { name: 'Emitidas' }).click();
  await a.getByRole('button', { name: `Anular la factura ${numeroFactura}` }).click();
  const dialogo = a.getByRole('dialog', { name: '¿Anular la factura?' });
  await expect(dialogo.getByRole('button', { name: 'Sí, anular factura' })).toBeDisabled();
  await dialogo.getByLabel('Motivo').fill('Prueba de anulación');
  await dialogo.getByRole('button', { name: 'Sí, anular factura' }).click();
  const anulada = a.getByText(new RegExp(`Factura [ABC] ${numeroFactura} anulada con la nota de crédito \\d{4}-\\d{8}`)).locator('xpath=ancestor::*[@role="status"][1]');
  await expect(anulada).toBeVisible();
  await expect(anulada.getByRole('button', { name: /Ver el PDF de la nota de crédito/ })).toBeVisible();

  // Queda en «Anuladas» y el pedido vuelve a «Por facturar».
  await a.getByRole('tab', { name: 'Anuladas' }).click();
  const anuladas = a.getByRole('list', { name: 'Facturas anuladas' });
  await expect(anuladas).toContainText(numeroFactura);
  await expect(anuladas).toContainText('Prueba de anulación');
  await a.getByRole('tab', { name: 'Por facturar' }).click();
  await expect(a.getByRole('list', { name: 'Pedidos por facturar' })).toContainText(`Pedido #${numeroPedido}`);

  await admin.contexto.close();
});

test('al registrar un pago, el aviso permite anularlo en el momento, con su motivo', async ({ browser }) => {
  const admin = await entrar(browser, 'admin@marquez.test');
  const a = admin.pagina;
  await a.goto('/cobranzas');
  await a.getByRole('button', { name: 'Registrar pago' }).first().click();
  const dialogo = a.getByRole('dialog');
  await dialogo.getByRole('combobox').first().click();
  await dialogo.getByRole('combobox').first().fill('El Parral');
  await dialogo.getByRole('option').first().click();
  await dialogo.getByLabel('Monto cobrado').fill('1500');
  await dialogo.getByRole('button', { name: 'Registrar pago' }).click();
  const aviso = a.getByText(/Pago de \$1\.500,00 de .* registrado/).locator('xpath=ancestor::*[@role="status"][1]');
  await expect(aviso).toBeVisible();
  await aviso.getByRole('button', { name: 'Anular el pago recién registrado' }).click();
  const anular = a.getByRole('dialog', { name: '¿Anular el pago?' });
  await anular.getByLabel('Motivo').fill('Monto equivocado');
  await anular.getByRole('button', { name: 'Sí, anular pago' }).click();
  await expect(a.getByText(/Pago anulado\. La deuda que cubría volvió a quedar pendiente/)).toBeVisible();
  await admin.contexto.close();
});

test('el repartidor ve en Cobranzas los cobros que registró, de hoy y de días anteriores', async ({ browser }) => {
  const repartidor = await entrar(browser, 'repartidor@marquez.test', { width: 390, height: 844 });
  const r = repartidor.pagina;
  await r.goto('/cobranzas');
  await expect(r.getByText('Cobrado hoy')).toBeVisible();
  const lista = r.getByRole('list', { name: 'Cobros que registré' });
  await expect(lista.getByRole('listitem').first()).toBeVisible(); // la demo tiene cobros en efectivo a su nombre
  await repartidor.contexto.close();
  // (Un comercio de la demo sirve de testigo de que el listado es de cada persona: no ve cobranzas.)
  const comercio = await entrar(browser, correoDeComercio('Maxikiosco El Parral'));
  await comercio.pagina.goto('/cobranzas');
  await expect(comercio.pagina.getByRole('list', { name: 'Cobros que registré' })).toHaveCount(0);
  await comercio.contexto.close();
});
