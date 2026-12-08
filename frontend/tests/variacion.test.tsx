import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Variacion } from '../src/componentes/Variacion';

describe('variación con color', () => {
  it('una mejora va en verde con flecha hacia arriba; una baja, en rojo con flecha hacia abajo', () => {
    const { rerender } = render(<Variacion pct={12.5} contexto="vs mes anterior" />);
    expect(screen.getByText('▲ +12,5 %')).toHaveClass('text-exito');
    expect(screen.getByText('vs mes anterior')).toBeInTheDocument();
    rerender(<Variacion pct={-27} contexto="vs mes anterior" />);
    expect(screen.getByText('▼ -27 %')).toHaveClass('text-error');
  });

  it('sin cambios va en gris, y sin con qué comparar no muestra nada', () => {
    const { container, rerender } = render(<Variacion pct={0} />);
    expect(screen.getByText('= 0 %')).toHaveClass('text-tinta-3');
    rerender(<Variacion pct={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('si subir es malo (por ejemplo la deuda), los colores se invierten', () => {
    const { rerender } = render(<Variacion pct={30} subirEsMalo />);
    expect(screen.getByText('▲ +30 %')).toHaveClass('text-error');
    rerender(<Variacion pct={-30} subirEsMalo />);
    expect(screen.getByText('▼ -30 %')).toHaveClass('text-exito');
  });
});
