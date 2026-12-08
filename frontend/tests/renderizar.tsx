import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { App } from '../src/App';
import { ProveedorAuth } from '../src/auth/ContextoAuth';
import { ProveedorCarrito } from '../src/carrito/ContextoCarrito';
import { crearClienteDeConsultas } from '../src/consulta';

/** Renderiza toda la aplicación en una ruta, bajo StrictMode como en desarrollo (detecta efectos que se ejecutan dos veces). */
export function renderizar(ruta = '/') {
  return render(
    <StrictMode>
      <QueryClientProvider client={crearClienteDeConsultas({ reintentar: false })}>
        <MemoryRouter initialEntries={[ruta]}>
          <ProveedorAuth>
            <ProveedorCarrito>
              <App />
            </ProveedorCarrito>
          </ProveedorAuth>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
