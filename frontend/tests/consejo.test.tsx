import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ConsejoUnaVez, NotaChica } from '../src/componentes/ConsejoUnaVez';

describe('ConsejoUnaVez', () => {
  it('se muestra hasta que la persona toca «Entendido» y después no vuelve a aparecer', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ConsejoUnaVez clave="de-prueba">Tocá las flechas para ordenar.</ConsejoUnaVez>);
    expect(screen.getByText('Tocá las flechas para ordenar.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByText('Tocá las flechas para ordenar.')).not.toBeInTheDocument();
    unmount();
    render(<ConsejoUnaVez clave="de-prueba">Tocá las flechas para ordenar.</ConsejoUnaVez>);
    expect(screen.queryByText('Tocá las flechas para ordenar.')).not.toBeInTheDocument();
    // Otro consejo es independiente.
    render(<ConsejoUnaVez clave="otro">Otro consejo.</ConsejoUnaVez>);
    expect(screen.getByText('Otro consejo.')).toBeInTheDocument();
  });

  it('la nota chica es solo texto: sin botones ni caja', () => {
    render(<NotaChica>Un comercio sin ubicación.</NotaChica>);
    expect(screen.getByText('Un comercio sin ubicación.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
