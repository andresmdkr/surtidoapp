import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOrdenArrastrable } from '../src/utilidades/useOrdenArrastrable';

function Lista({ ids, alOrdenar, activo = true }: { ids: number[]; alOrdenar: (ids: number[]) => void; activo?: boolean }) {
  const { registrar, propsDe, estiloDe, arrastrando } = useOrdenArrastrable({ activo, ids, alOrdenar });
  return (
    <ul>
      {ids.map((id) => (
        <li key={id} ref={registrar(id)} {...propsDe(id)} style={estiloDe(id)} data-testid={`fila-${id}`} data-arrastrando={arrastrando === id ? 'si' : 'no'}>
          Fila {id}
          <button type="button">botón {id}</button>
        </li>
      ))}
    </ul>
  );
}

/** Cada fila mide 100 px de alto y están apiladas: la 1 en 0, la 2 en 100, la 3 en 200… */
function simularGeometria(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const n = Number(this.dataset.testid?.replace('fila-', '') ?? 0);
    const top = n ? (n - 1) * 100 : 0;
    return { top, bottom: top + 100, left: 0, right: 300, width: 300, height: 100, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
}

describe('ordenar arrastrando una fila', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    simularGeometria();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vi.fn() });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('manteniendo apretada una fila vibra, y al soltarla más abajo queda ahí y las otras suben', () => {
    const alOrdenar = vi.fn();
    render(<Lista ids={[1, 2, 3, 4]} alOrdenar={alOrdenar} />);
    fireEvent.pointerDown(screen.getByTestId('fila-1'), { clientX: 50, clientY: 50, pointerType: 'touch', button: 0 });
    expect(screen.getByTestId('fila-1')).toHaveAttribute('data-arrastrando', 'no'); // todavía no pasó el tiempo
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(navigator.vibrate).toHaveBeenCalled();
    expect(screen.getByTestId('fila-1')).toHaveAttribute('data-arrastrando', 'si');
    // La llevan un poco más allá del centro de la tercera fila (y = 250): queda en tercer lugar.
    act(() => {
      fireEvent.pointerMove(window, { clientX: 50, clientY: 260 });
    });
    expect(screen.getByTestId('fila-1').style.transform).toContain('translateY(210px)');
    expect(screen.getByTestId('fila-2').style.transform).toBe('translateY(-100px)'); // las que quedan en el medio suben
    expect(screen.getByTestId('fila-3').style.transform).toBe('translateY(-100px)');
    expect(screen.getByTestId('fila-4').style.transform).toBe('translateY(0px)');
    act(() => {
      fireEvent.pointerUp(window);
    });
    expect(alOrdenar).toHaveBeenCalledWith([2, 3, 1, 4]);
    expect(screen.getByTestId('fila-1')).toHaveAttribute('data-arrastrando', 'no');
  });

  it('si se suelta en el mismo lugar no cambia nada, y si se mueve antes de tiempo es un desplazamiento común', () => {
    const alOrdenar = vi.fn();
    render(<Lista ids={[1, 2, 3]} alOrdenar={alOrdenar} />);
    fireEvent.pointerDown(screen.getByTestId('fila-2'), { clientX: 50, clientY: 150, pointerType: 'touch', button: 0 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    act(() => {
      fireEvent.pointerUp(window);
    });
    expect(alOrdenar).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByTestId('fila-3'), { clientX: 50, clientY: 250, pointerType: 'touch', button: 0 });
    act(() => {
      fireEvent.pointerMove(window, { clientX: 50, clientY: 300 }); // se mueve antes de los 450 ms: cancela
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByTestId('fila-3')).toHaveAttribute('data-arrastrando', 'no');
    expect(navigator.vibrate).toHaveBeenCalledTimes(1); // solo la del primer arrastre
  });

  it('los botones de la fila no empiezan un arrastre, y con el orden desactivado tampoco', () => {
    const alOrdenar = vi.fn();
    const { rerender } = render(<Lista ids={[1, 2]} alOrdenar={alOrdenar} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'botón 1' }), { clientX: 50, clientY: 50, pointerType: 'touch', button: 0 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByTestId('fila-1')).toHaveAttribute('data-arrastrando', 'no');
    rerender(<Lista ids={[1, 2]} alOrdenar={alOrdenar} activo={false} />);
    fireEvent.pointerDown(screen.getByTestId('fila-1'), { clientX: 50, clientY: 50, pointerType: 'touch', button: 0 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByTestId('fila-1')).toHaveAttribute('data-arrastrando', 'no');
  });
});
