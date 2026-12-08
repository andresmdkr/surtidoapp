import { defineConfig } from '@playwright/test';

/**
 * Pruebas de punta a punta: un navegador real recorre la aplicación (frontend + backend + base de datos).
 *
 * Antes de correr, `global-setup.ts` deja la base LOCAL con la demostración definitiva (borra lo que hubiera): por eso
 * se niega a correr si DATABASE_URL no apunta a esta computadora. Los servidores se levantan solos si no están andando.
 * Usa Microsoft Edge (ya instalado en Windows); con E2E_NAVEGADOR=chromium se usa el Chromium de Playwright
 * (antes: npx playwright install chromium).
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  // Las pruebas comparten una misma base de datos: van de a una.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    channel: process.env.E2E_NAVEGADOR === 'chromium' ? undefined : 'msedge',
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    { command: 'npm exec -w backend -- tsx src/server.ts', cwd: '..', port: 3001, reuseExistingServer: true, timeout: 180_000 },
    { command: 'npm run dev -w frontend', cwd: '..', port: 5173, reuseExistingServer: true, timeout: 180_000 },
  ],
});
