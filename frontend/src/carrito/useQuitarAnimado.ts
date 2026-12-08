import { useEffect, useRef, useState } from 'react';

const DURACION_MS = 280;

/**
 * Sacar un producto del pedido con animación: primero la fila se marca como «saliendo» (clase `fila-sale`) y, cuando termina de
 * deslizarse, se quita de verdad. Si la pantalla se cierra antes, igual se quita.
 */
export function useQuitarAnimado(quitar: (productoId: number) => void) {
  const [saliendo, setSaliendo] = useState<ReadonlySet<number>>(new Set());
  const pendientes = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const quitarRef = useRef(quitar);
  useEffect(() => {
    quitarRef.current = quitar;
  });

  const quitarAnimado = (productoId: number): void => {
    if (pendientes.current.has(productoId)) return;
    setSaliendo((previo) => new Set(previo).add(productoId));
    pendientes.current.set(
      productoId,
      setTimeout(() => {
        pendientes.current.delete(productoId);
        quitarRef.current(productoId);
        setSaliendo((previo) => {
          const nuevo = new Set(previo);
          nuevo.delete(productoId);
          return nuevo;
        });
      }, DURACION_MS),
    );
  };

  return { quitarAnimado, clase: (productoId: number): string => (saliendo.has(productoId) ? 'fila-sale' : '') };
}
