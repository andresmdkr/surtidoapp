import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESUMEN_PLATAFORMA } from './datos-plataforma';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_DEPOSITO, PERFIL_DUENO, PERFIL_REPARTIDOR, rutasConSesion } from './servidor-falso';

/** Simula una pantalla de celular: la consulta de ancho máximo coincide. */
function comoCelular(): void {
  vi.stubGlobal('matchMedia', (consulta: string) => ({
    matches: consulta.includes('max-width'),
    media: consulta,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  }));
}

function servidor(perfil = PERFIL_ADMIN, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 3 }),
    'GET /pedidos/contadores': () => json({ pendiente: 2, revisar: 1, confirmado: 0, preparado: 0 }),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /reportes/resumen': () => json({ error: { codigo: 'X', mensaje: 'no importa' } }, 500),
    'GET /plataforma/resumen': () => json(RESUMEN_PLATAFORMA),
    ...extra,
  });
}

const sinNumero = (e: HTMLElement): string | undefined => e.textContent?.replace(/^\d+|\d+$/g, '');

beforeEach(comoCelular);
afterEach(() => vi.unstubAllGlobals());

describe('disposición de celular', () => {
  it('la navegación va abajo: cuatro secciones de uso diario y «Más», con los números de lo pendiente', async () => {
    servidor();
    renderizar('/');
    const barra = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(within(barra).getAllByRole('link').map(sinNumero)).toEqual(['Resumen', 'Pedidos', 'Asistente', 'Comercios']);
    expect(await within(barra).findByLabelText('3 pedidos por atender')).toHaveTextContent('3');
    expect(await within(barra).findByRole('button', { name: 'Más opciones (3 alertas de stock)' })).toBeInTheDocument();
    // Ya no hay un botón de menú arriba a un costado.
    expect(screen.queryByRole('button', { name: 'Abrir menú' })).not.toBeInTheDocument();
  });

  it('la búsqueda y los avisos están en la barra de arriba, una sola vez (no repetidos en cada pantalla)', async () => {
    servidor();
    renderizar('/configuracion');
    await screen.findByRole('heading', { level: 1, name: 'Configuración' });
    expect(screen.getAllByRole('button', { name: /^Notificaciones/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Buscar' })).toHaveLength(1);
    const arriba = screen.getByRole('banner', { name: 'Barra superior' });
    expect(within(arriba).getByRole('button', { name: /^Notificaciones/ })).toBeInTheDocument();
    expect(within(arriba).getByRole('button', { name: 'Buscar' })).toBeInTheDocument();
  });

  it('«Más» abre un menú con el resto de las secciones, la cuenta y salir', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: /^Más opciones/ }));
    const menu = await screen.findByRole('dialog', { name: 'Menú' });
    const secciones = within(menu).getAllByRole('link').map(sinNumero);
    expect(secciones).toEqual(['Catálogo y precios', 'Promociones', 'Stock', 'Reparto', 'Cobranzas', 'Facturación', 'Reportes', 'Mi suscripción', 'Usuarios', 'Configuración', 'Ayuda']);
    expect(within(menu).getByText('Martín Rojas')).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Salir' })).toBeInTheDocument();
    // Tocar una sección va a ella y cierra el menú.
    await user.click(within(menu).getByRole('link', { name: 'Configuración' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Configuración' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Menú' })).not.toBeInTheDocument();
  });

  it('la sección actual se marca en la barra', async () => {
    servidor();
    renderizar('/pedidos');
    const barra = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(within(barra).getByRole('link', { name: /Pedidos/ })).toHaveAttribute('aria-current', 'page');
    expect(within(barra).getByRole('link', { name: 'Resumen' })).not.toHaveAttribute('aria-current');
  });

  it('el comercio tiene Inicio, Catálogo, Mis pedidos y Mi cuenta', async () => {
    servidor(PERFIL_COMERCIO, { 'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 3 }) });
    renderizar('/');
    const barra = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(within(barra).getAllByRole('link').map((e) => e.textContent)).toEqual(['Inicio', 'Catálogo', 'Mis pedidos', 'Mi cuenta']);
    expect(within(barra).queryByLabelText(/pedidos por atender/)).not.toBeInTheDocument();
  });

  it('el repartidor y el dueño reciben las secciones que les corresponden', async () => {
    servidor(PERFIL_REPARTIDOR);
    const { unmount } = renderizar('/');
    const barra = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(within(barra).getAllByRole('link').map(sinNumero)).toEqual(['Entregas', 'Comercios', 'Cobranzas', 'Resumen']);
    unmount();

    servidor(PERFIL_DUENO);
    renderizar('/');
    const barraDueno = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(within(barraDueno).getAllByRole('link').map((e) => e.textContent)).toEqual(['Resumen', 'Distribuidoras', 'Cobros', 'Planes']);
  });

  it('al repartidor, el número de «Entregas» son los pedidos listos para repartir (lo mismo que dice su inicio)', async () => {
    servidor(PERFIL_REPARTIDOR, { 'GET /pedidos/contadores': () => json({ pendiente: 2, revisar: 1, confirmado: 0, preparado: 5 }) });
    renderizar('/');
    const barra = await screen.findByRole('navigation', { name: 'Navegación principal' });
    expect(await within(barra).findByLabelText('5 pedidos por atender')).toHaveTextContent('5');
    expect(await screen.findByText('Tenés 5 pedidos listos para repartir.')).toBeInTheDocument();
  });

  it('el inicio del depósito muestra lo que espera (por confirmar, para preparar y stock bajo) con un acceso a cada lista', async () => {
    servidor(PERFIL_DEPOSITO, { 'GET /pedidos/contadores': () => json({ pendiente: 2, revisar: 1, confirmado: 4, preparado: 0 }) });
    renderizar('/');
    expect(await screen.findByRole('link', { name: /^4\s*Para preparar/ })).toHaveAttribute('href', '/pedidos?estado=confirmado');
    expect(screen.getByRole('link', { name: /^3\s*Por confirmar o revisar/ })).toHaveAttribute('href', '/pedidos?estado=pendiente');
    expect(await screen.findByRole('link', { name: /^3\s*Productos bajo el mínimo/ })).toHaveAttribute('href', '/stock');
  });

  it('en computadora sigue la barra lateral, sin la barra de abajo', async () => {
    vi.unstubAllGlobals(); // sin matchMedia: se asume computadora
    servidor();
    renderizar('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('navigation', { name: 'Navegación principal' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
  });
});
