import type { Browser, BrowserContext, Page } from '@playwright/test';

export const PASSWORD = 'Marquez2026!';

/** El correo de ejemplo de un comercio de la demo: su nombre sin tildes y con puntos («Maxikiosco El Parral» → maxikiosco.el.parral@example.com). */
export const correoDeComercio = (nombre: string): string =>
  `${nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '')}@example.com`;

export interface Sesion {
  contexto: BrowserContext;
  pagina: Page;
}

/** Abre una persona distinta en su propio navegador (cookies aparte) y la hace iniciar sesión. */
export async function entrar(browser: Browser, correo: string, viewport = { width: 1280, height: 900 }): Promise<Sesion> {
  const contexto = await browser.newContext({ viewport, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
  // Google Maps no se usa en las pruebas: si la app intenta llevar a la navegación, se contesta algo vacío.
  await contexto.route(/google\.com\/maps/, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Google Maps</title>' }));
  const pagina = await contexto.newPage();
  await pagina.goto('/login');
  await pagina.locator('input[name=email]').fill(correo);
  await pagina.locator('input[name=password]').fill(PASSWORD);
  await pagina.keyboard.press('Enter');
  await pagina.waitForURL((u) => !u.pathname.startsWith('/login'));
  return { contexto, pagina };
}
