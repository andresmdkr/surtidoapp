import { useEffect, useState } from 'react';

/** Devuelve `valor` recién cuando dejó de cambiar durante `espera` ms (para no consultar en cada tecla). */
export function useDebounce<T>(valor: T, espera = 300): T {
  const [retrasado, setRetrasado] = useState(valor);
  useEffect(() => {
    const temporizador = setTimeout(() => setRetrasado(valor), espera);
    return () => clearTimeout(temporizador);
  }, [valor, espera]);
  return retrasado;
}
