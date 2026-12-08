import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ZONAS } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_REPARTIDOR, PERFIL_VENDEDOR, rutasConSesion, sinContenido } from './servidor-falso';

function servidor(perfil = PERFIL_ADMIN, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /zonas': () => json(ZONAS),
    ...extra,
  });
}
const tarjeta = async (nombre: string): Promise<HTMLElement> => {
  const titulo = await screen.findByRole('heading', { name: nombre });
  return titulo.closest('li') as HTMLElement;
};

describe('reparto', () => {
  it('muestra cada zona con sus días, la cantidad de comercios y la próxima entrega', async () => {
    servidor();
    renderizar('/reparto');
    expect(await screen.findByRole('heading', { level: 1, name: 'Reparto' })).toBeInTheDocument();
    expect(await screen.findByText(/3 zonas de reparto/)).toBeInTheDocument();

    const centro = within(await tarjeta('Capital · Centro'));
    expect(centro.getByText('9 comercios')).toHaveAttribute('href', '/comercios?zonaId=1');
    expect(centro.getByText('lunes, miércoles y viernes')).toBeInTheDocument();
    expect(centro.getByText('miércoles 07/10/2026')).toBeInTheDocument();
    // Los chips de días informan también a lectores de pantalla.
    expect(centro.getByText('lunes: hay entrega', { exact: false })).toBeInTheDocument();
    expect(centro.getByText('martes: no hay entrega', { exact: false })).toBeInTheDocument();

    expect(within(await tarjeta('Rivadavia')).getByText('martes y jueves')).toBeInTheDocument();
    expect(within(await tarjeta('Zona nueva')).getByText('0 comercios')).toBeInTheDocument();
  });

  it('el repartidor las ve pero no puede crearlas, editarlas ni eliminarlas', async () => {
    servidor(PERFIL_REPARTIDOR);
    renderizar('/reparto');
    await tarjeta('Capital · Centro');
    expect(screen.queryByRole('button', { name: 'Nueva zona' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar la zona/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Eliminar la zona/ })).not.toBeInTheDocument();
  });

  it('el vendedor y el comercio no acceden a la sección de reparto', async () => {
    for (const perfil of [PERFIL_VENDEDOR, PERFIL_COMERCIO]) {
      servidor(perfil);
      const { unmount } = renderizar('/reparto');
      expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
      unmount();
    }
  });

  describe('alta y edición de zonas', () => {
    it('valida el nombre y que haya al menos un día', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor();
      renderizar('/reparto');
      await user.click(await screen.findByRole('button', { name: 'Nueva zona' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nueva zona de reparto' });
      await user.click(within(dialogo).getByRole('button', { name: 'Crear zona' }));
      expect(await within(dialogo).findByText('Escribí el nombre de la zona')).toBeInTheDocument();
      expect(within(dialogo).getByText('Elegí al menos un día de entrega')).toBeInTheDocument();
      expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/zonas')).toBe(false);
    });

    it('crea una zona eligiendo los días con los botones', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor(PERFIL_ADMIN, { 'POST /zonas': () => json({ id: 9, nombre: 'Zonda', diasEntrega: [2, 5], proximaEntrega: '2026-10-06', cantidadComercios: 0 }, 201) });
      renderizar('/reparto');
      await user.click(await screen.findByRole('button', { name: 'Nueva zona' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Nueva zona de reparto' });
      await user.type(within(dialogo).getByLabelText('Nombre de la zona'), 'Zonda');

      const viernes = within(dialogo).getByRole('button', { name: 'viernes' });
      const martes = within(dialogo).getByRole('button', { name: 'martes' });
      expect(viernes).toHaveAttribute('aria-pressed', 'false');
      await user.click(viernes);
      await user.click(martes);
      expect(viernes).toHaveAttribute('aria-pressed', 'true');
      expect(within(dialogo).getByText('Se entrega los martes y viernes.')).toBeInTheDocument();
      // Se puede apagar un día.
      await user.click(within(dialogo).getByRole('button', { name: 'lunes' }));
      await user.click(within(dialogo).getByRole('button', { name: 'lunes' }));
      expect(within(dialogo).getByRole('button', { name: 'lunes' })).toHaveAttribute('aria-pressed', 'false');

      await user.click(within(dialogo).getByRole('button', { name: 'Crear zona' }));
      expect(await screen.findByText('Creamos la zona “Zonda”.')).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/zonas')?.cuerpo).toEqual({ nombre: 'Zonda', diasEntrega: [2, 5] });
    });

    it('edita una zona y avisa a cuántos comercios afecta; muestra el error si el nombre ya existe', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor(PERFIL_ADMIN, { 'PUT /zonas/2': () => errorApi(409, 'NOMBRE_EN_USO', 'Ya existe una zona con ese nombre') });
      renderizar('/reparto');
      await tarjeta('Rivadavia');
      await user.click(screen.getByRole('button', { name: 'Editar la zona Rivadavia' }));
      const dialogo = await screen.findByRole('dialog', { name: 'Editar zona' });
      expect(within(dialogo).getByLabelText('Nombre de la zona')).toHaveValue('Rivadavia');
      expect(within(dialogo).getByRole('button', { name: 'martes' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(dialogo).getByText('Este cambio afecta la fecha de entrega de 8 comercios.')).toBeInTheDocument();

      await user.clear(within(dialogo).getByLabelText('Nombre de la zona'));
      await user.type(within(dialogo).getByLabelText('Nombre de la zona'), 'Capital · Centro');
      await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
      expect(await within(dialogo).findByText('Ya existe una zona con ese nombre')).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'PUT')?.cuerpo).toEqual({ nombre: 'Capital · Centro', diasEntrega: [2, 4] });
    });
  });

  describe('eliminación de zonas', () => {
    it('no deja eliminar una zona con comercios', async () => {
      servidor();
      renderizar('/reparto');
      await tarjeta('Rivadavia');
      expect(screen.getByRole('button', { name: 'Eliminar la zona Rivadavia' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Eliminar la zona Zona nueva' })).toBeEnabled();
    });

    it('elimina una zona vacía previa confirmación', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor(PERFIL_ADMIN, { 'DELETE /zonas/5': () => sinContenido() });
      renderizar('/reparto');
      await tarjeta('Zona nueva');
      await user.click(screen.getByRole('button', { name: 'Eliminar la zona Zona nueva' }));
      const dialogo = await screen.findByRole('dialog', { name: '¿Eliminar la zona?' });
      await user.click(within(dialogo).getByRole('button', { name: 'Sí, eliminar' }));
      expect(await screen.findByText('Eliminamos la zona “Zona nueva”.')).toBeInTheDocument();
      expect(llamadas.some((l) => l.metodo === 'DELETE' && l.ruta === '/zonas/5')).toBe(true);
    });

    it('muestra el motivo cuando el servidor no la deja eliminar', async () => {
      const user = userEvent.setup();
      servidor(PERFIL_ADMIN, { 'DELETE /zonas/5': () => errorApi(409, 'ZONA_CON_COMERCIOS', 'La zona tiene comercios asignados. Pasalos a otra zona antes de eliminarla.') });
      renderizar('/reparto');
      await tarjeta('Zona nueva');
      await user.click(screen.getByRole('button', { name: 'Eliminar la zona Zona nueva' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, eliminar' }));
      expect(await screen.findByText(/tiene comercios asignados/)).toBeInTheDocument();
    });
  });

  it('sin zonas, invita a crear la primera', async () => {
    servidor(PERFIL_ADMIN, { 'GET /zonas': () => json([]) });
    renderizar('/reparto');
    expect(await screen.findByText('Todavía no hay zonas de reparto')).toBeInTheDocument();
  });
});
