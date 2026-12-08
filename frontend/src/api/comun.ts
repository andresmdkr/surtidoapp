export interface Pagina<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}

/** Arma el `?a=1&b=2` de una consulta, salteando los valores vacíos. */
export function construirConsulta(parametros: Record<string, string | number | boolean | null | undefined>): string {
  const consulta = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor === undefined || valor === null || valor === '') continue;
    consulta.set(clave, String(valor));
  }
  const texto = consulta.toString();
  return texto ? `?${texto}` : '';
}
