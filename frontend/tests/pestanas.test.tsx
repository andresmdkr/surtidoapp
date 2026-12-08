import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Pestanas } from '../src/componentes/Pestanas';

const PESTANAS = [
  { id: 'pendiente', texto: 'Por confirmar', contador: 2 },
  { id: 'revisar', texto: 'A revisar', contador: 1, urgente: true },
  { id: 'entregado', texto: 'Entregados', contador: 0 },
] as const;

describe('Pestanas', () => {
  it('marca la pestaña elegida y avisa cuál se tocó', async () => {
    const user = userEvent.setup();
    const alCambiar = vi.fn();
    render(<Pestanas etiqueta="Estado de los pedidos" pestanas={PESTANAS} activa="pendiente" onCambiar={alCambiar} />);

    expect(screen.getByRole('tablist', { name: 'Estado de los pedidos' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Por confirmar/, selected: true })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /A revisar/ })).toHaveAttribute('aria-selected', 'false');

    await user.click(screen.getByRole('tab', { name: /A revisar/ }));
    expect(alCambiar).toHaveBeenCalledWith('revisar');
  });

  it('muestra el contador al lado del texto y lo esconde cuando es cero', () => {
    render(<Pestanas etiqueta="Estado de los pedidos" pestanas={PESTANAS} activa="pendiente" onCambiar={() => {}} />);
    expect(screen.getByRole('tab', { name: /Por confirmar/ })).toHaveTextContent('Por confirmar2');
    expect(screen.getByRole('tab', { name: /A revisar/ })).toHaveTextContent('A revisar1');
    expect(screen.getByRole('tab', { name: 'Entregados' })).toHaveTextContent(/^Entregados$/);
  });

  it('la pantalla que lo usa guarda cuál está elegida', async () => {
    const user = userEvent.setup();
    function Pantalla() {
      const [activa, setActiva] = useState<'pendiente' | 'revisar' | 'entregado'>('pendiente');
      return (
        <>
          <Pestanas etiqueta="Estado de los pedidos" pestanas={PESTANAS} activa={activa} onCambiar={setActiva} />
          <p>Viendo: {activa}</p>
        </>
      );
    }
    render(<Pantalla />);
    await user.click(screen.getByRole('tab', { name: 'Entregados' }));
    expect(screen.getByRole('tab', { name: 'Entregados', selected: true })).toBeInTheDocument();
    expect(screen.getByText('Viendo: entregado')).toBeInTheDocument();
  });
});
