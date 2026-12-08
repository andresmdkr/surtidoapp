const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/**
 * Dígito verificador de un CUIT a partir de sus primeros 10 dígitos.
 * Devuelve 10 cuando no existe un CUIT válido con ese prefijo y documento.
 */
export function digitoVerificadorCuit(primeros10: string): number {
  if (!/^\d{10}$/.test(primeros10)) throw new Error('Se esperaban 10 dígitos');
  const suma = [...primeros10].reduce((acc, d, i) => acc + Number(d) * PESOS[i]!, 0);
  const digito = 11 - (suma % 11);
  return digito === 11 ? 0 : digito;
}

/** Valida el formato (con o sin guiones) y el dígito verificador de un CUIT/CUIL. */
export function esCuitValido(cuit: string): boolean {
  const limpio = cuit.replace(/-/g, '');
  if (!/^\d{11}$/.test(limpio)) return false;
  if (!['20', '23', '24', '27', '30', '33', '34'].includes(limpio.slice(0, 2))) return false;
  return digitoVerificadorCuit(limpio.slice(0, 10)) === Number(limpio[10]);
}

/**
 * Arma un CUIT con formato `NN-NNNNNNNN-D` a partir del prefijo y el documento.
 * Si con ese documento no existe CUIT válido, devuelve null (probar con otro documento).
 */
export function armarCuit(
  prefijo: '20' | '23' | '24' | '27' | '30' | '33' | '34',
  documento: number,
): string | null {
  const dni = String(documento).padStart(8, '0');
  const digito = digitoVerificadorCuit(`${prefijo}${dni}`);
  return digito === 10 ? null : `${prefijo}-${dni}-${digito}`;
}
