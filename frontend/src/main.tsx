import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { escucharInstalacion } from './pwa/instalacion';
import { ProveedorAuth } from './auth/ContextoAuth';
import { ProveedorCarrito } from './carrito/ContextoCarrito';
import { LimiteDeErrores } from './componentes/LimiteDeErrores';
import { crearClienteDeConsultas } from './consulta';
import './estilos/index.css';

escucharInstalacion();

// El service worker atiende las notificaciones push (y, en la etapa de PWA, la caché sin conexión).
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');

const clienteDeConsultas = crearClienteDeConsultas();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LimiteDeErrores>
      <QueryClientProvider client={clienteDeConsultas}>
        <BrowserRouter>
          <ProveedorAuth>
            <ProveedorCarrito>
              <App />
            </ProveedorCarrito>
          </ProveedorAuth>
        </BrowserRouter>
      </QueryClientProvider>
    </LimiteDeErrores>
  </StrictMode>,
);
