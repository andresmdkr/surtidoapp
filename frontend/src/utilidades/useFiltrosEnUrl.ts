import { useSearchParams } from 'react-router';

const PREFIJO = 'lista:';

/** Los filtros con los que se dejó una lista (como «?estado=preparado&pagina=2»), para volver a ella tal cual estaba. */
export function ultimaListaDe(clave: string): string {
  try {
    return sessionStorage.getItem(PREFIJO + clave) ?? '';
  } catch {
    return '';
  }
}

/**
 * Filtros de una lista guardados en la dirección (?estado=…&pagina=…): al abrir un elemento y volver, la lista queda en la
 * misma pestaña y página. Los valores iguales a los de origen no se escriben en la dirección.
 */
export function useFiltrosEnUrl<T extends Record<string, string>>(
  porDefecto: T,
  clave: string,
): [T, (cambios: Partial<T>) => void] {
  const [parametros, fijarParametros] = useSearchParams();
  const valores = { ...porDefecto };
  for (const k of Object.keys(porDefecto))
    valores[k as keyof T] = (parametros.get(k) ?? porDefecto[k]!) as T[keyof T];

  const fijar = (cambios: Partial<T>): void => {
    fijarParametros(
      (previos) => {
        const nuevos = new URLSearchParams(previos);
        for (const [k, v] of Object.entries(cambios)) {
          if (v === undefined || v === porDefecto[k]) nuevos.delete(k);
          else nuevos.set(k, v);
        }
        try {
          const texto = nuevos.toString();
          sessionStorage.setItem(PREFIJO + clave, texto ? `?${texto}` : '');
        } catch {
          /* sin almacenamiento: la dirección igual conserva los filtros */
        }
        return nuevos;
      },
      { replace: true },
    );
  };
  return [valores, fijar];
}
