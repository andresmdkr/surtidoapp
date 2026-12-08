import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { alExpirarLaSesion, fijarTokenAcceso } from '../src/api/cliente';
import { SocketFalso, sockets } from './socket-falso';

// Con muchas pruebas en paralelo la máquina se demora: se espera un poco más antes de dar por perdido un elemento.
configure({ asyncUtilTimeout: 4000 });

// Ninguna prueba abre una conexión real: se usa una de mentira que se puede manejar desde la prueba.
vi.mock('socket.io-client', () => ({ io: (opciones: unknown) => new SocketFalso(opciones) }));

// jsdom no implementa estas funciones (se usan para la vista previa de imágenes).
if (!URL.createObjectURL) {
  URL.createObjectURL = () => 'blob:prueba';
  URL.revokeObjectURL = () => {};
}

afterEach(() => {
  cleanup();
  sockets.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear(); // el carrito se guarda en el navegador: cada prueba arranca limpia
  // El cliente guarda estado a nivel de módulo (token y callback): se limpia entre pruebas.
  fijarTokenAcceso(null);
  alExpirarLaSesion(null);
});
