/** Peso máximo que acepta el servidor para la imagen de un producto. */
export const MAX_BYTES_IMAGEN = 2 * 1024 * 1024;
export const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];

/** Lado más largo al que se achica una foto: alcanza de sobra para el catálogo y para que el asistente lea la etiqueta. */
const LADO_MAXIMO = 1600;
/** Se apunta un poco por debajo del tope para no quedar justo en el límite. */
const OBJETIVO_BYTES = Math.floor(MAX_BYTES_IMAGEN * 0.92);
const CALIDADES = [0.86, 0.76, 0.66, 0.54];

export class ErrorDeImagen extends Error {}

const aBlob = (lienzo: HTMLCanvasElement, calidad: number): Promise<Blob | null> => new Promise((resolver) => lienzo.toBlob(resolver, 'image/jpeg', calidad));

/**
 * Deja una foto lista para subir: si ya es JPG, PNG o WebP de hasta 2 MB se usa tal cual; si es más pesada (como casi
 * cualquier foto del celular) o de otro formato, se achica y se baja la calidad hasta que entre en 2 MB.
 * Lanza ErrorDeImagen si el navegador no puede abrirla.
 */
export async function prepararImagen(archivo: File): Promise<File> {
  if (TIPOS_IMAGEN.includes(archivo.type) && archivo.size <= MAX_BYTES_IMAGEN) return archivo;
  if (!archivo.type.startsWith('image/')) throw new ErrorDeImagen('Elegí una imagen (JPG, PNG o WebP).');

  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(archivo);
  } catch {
    throw new ErrorDeImagen('No se pudo abrir esa imagen. Probá con una foto JPG, PNG o WebP.');
  }
  try {
    let escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
    for (let intento = 0; intento < 4; intento++) {
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.max(1, Math.round(imagen.width * escala));
      lienzo.height = Math.max(1, Math.round(imagen.height * escala));
      const contexto = lienzo.getContext('2d');
      if (!contexto) throw new ErrorDeImagen('No se pudo procesar la imagen en este navegador.');
      contexto.fillStyle = '#ffffff'; // el JPG no tiene transparencia: lo transparente queda blanco
      contexto.fillRect(0, 0, lienzo.width, lienzo.height);
      contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      for (const calidad of CALIDADES) {
        const blob = await aBlob(lienzo, calidad);
        if (blob && blob.size <= OBJETIVO_BYTES) return new File([blob], `${archivo.name.replace(/\.[^.]+$/, '') || 'foto'}.jpg`, { type: 'image/jpeg' });
      }
      escala *= 0.75; // sigue pesando mucho: se achica más
    }
  } finally {
    imagen.close();
  }
  throw new ErrorDeImagen('No se pudo bajar la imagen a 2 MB. Probá con otra foto.');
}
