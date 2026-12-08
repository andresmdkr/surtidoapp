import { QueryClient } from '@tanstack/react-query';
import { ErrorApi } from './api/cliente';

/**
 * Cliente de consultas de datos del servidor (caché, reintentos, estados de carga).
 * No se reintentan los errores 4xx (el servidor ya dijo que el pedido está mal); sí un fallo de red, una vez.
 */
export function crearClienteDeConsultas({ reintentar = true }: { reintentar?: boolean } = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: reintentar ? (intentos, error) => intentos < 1 && !(error instanceof ErrorApi && error.estado >= 400 && error.estado < 500) : false,
      },
    },
  });
}
