import { useEffect, useState } from 'react';

/** Franja que avisa cuando se pierde internet. La aplicación sigue abierta, pero los datos y las acciones necesitan conexión. */
export function AvisoSinConexion() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  useEffect(() => {
    const alCambiar = (): void => setEnLinea(navigator.onLine);
    window.addEventListener('online', alCambiar);
    window.addEventListener('offline', alCambiar);
    return () => {
      window.removeEventListener('online', alCambiar);
      window.removeEventListener('offline', alCambiar);
    };
  }, []);
  if (enLinea) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-0 top-0 z-50 bg-aviso px-4 py-2 text-center text-[12.5px] font-semibold text-white">
      Sin conexión. Hasta que vuelva internet algunas acciones no van a funcionar; tu pedido en armado se conserva.
    </div>
  );
}
