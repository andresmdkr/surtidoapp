import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvisoSinConexion } from '../src/componentes/AvisoSinConexion';
import { InstalarApp } from '../src/componentes/InstalarApp';
import { escucharInstalacion } from '../src/pwa/instalacion';

describe('aviso de sin conexión', () => {
  afterEach(() => vi.restoreAllMocks());

  it('aparece al perder internet y desaparece al recuperarlo', () => {
    render(<AvisoSinConexion />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('status')).toHaveTextContent(/Sin conexión/);
    expect(screen.getByRole('status')).toHaveTextContent(/tu pedido en armado se conserva/);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('arranca visible si ya no había conexión', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<AvisoSinConexion />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});

describe('instalar la aplicación', () => {
  it('sin el evento del navegador explica cómo instalarla a mano', () => {
    render(<InstalarApp />);
    expect(screen.getByRole('heading', { name: 'Instalar la aplicación' })).toBeInTheDocument();
    expect(screen.getByText(/Instalar aplicación/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('cuando el navegador la ofrece, muestra el botón y lanza la instalación', async () => {
    const user = userEvent.setup();
    escucharInstalacion();
    render(<InstalarApp />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const evento = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' as const }) });
    act(() => {
      window.dispatchEvent(evento);
    });
    expect(evento.defaultPrevented).toBe(true); // se guarda para usarlo cuando la persona toque el botón
    await user.click(await screen.findByRole('button', { name: 'Instalar' }));
    expect(prompt).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument());
  });

  it('si ya corre instalada, lo dice', () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: consulta.includes('standalone'), media: consulta }));
    render(<InstalarApp />);
    expect(screen.getByText('Ya estás usando la aplicación instalada.')).toBeInTheDocument();
  });
});
