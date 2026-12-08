/** Enlaces para llamar, escribir por WhatsApp y abrir una dirección en Google Maps. */

/** Abre la dirección en Google Maps (en el celular, en la app de mapas). */
export function urlMapa(direccion: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion.trim())}`;
}

/** Abre Google Maps con la ruta hasta ese punto (en el celular, la app de mapas lista para navegar). */
export function urlComoLlegar(latitud: number, longitud: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitud},${longitud}`;
}

/** Abre Google Maps en ese punto, sin trazar ruta. */
export function urlVerPunto(latitud: number, longitud: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitud},${longitud}`;
}

/** Número para `tel:`: solo dígitos y el «+» inicial. */
export function urlTelefono(telefono: string): string {
  return `tel:${telefono.replace(/[^\d+]/g, '')}`;
}

/**
 * Número de WhatsApp para Argentina: código de país + 9 + característica + número, sin ceros ni el «15».
 * Acepta formatos comunes: «264 4000-000», «0264 15 400-0000», «+54 9 264 400-0000».
 */
export function numeroWhatsapp(telefono: string): string | null {
  let d = telefono.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) d = d.slice(1);
  }
  d = d.replace(/^0/, '');
  // «característica + 15 + número» (12 dígitos con el 15): se saca el 15.
  const conQuince = /^(\d{2,4})15(\d{6,8})$/.exec(d);
  if (d.length === 12 && conQuince && conQuince[1]!.length + conQuince[2]!.length === 10) d = `${conQuince[1]}${conQuince[2]}`;
  return d.length >= 10 && d.length <= 11 ? `549${d}` : null;
}

export function urlWhatsapp(telefono: string, mensaje?: string): string | null {
  const numero = numeroWhatsapp(telefono);
  if (!numero) return null;
  return `https://wa.me/${numero}${mensaje ? `?text=${encodeURIComponent(mensaje)}` : ''}`;
}
