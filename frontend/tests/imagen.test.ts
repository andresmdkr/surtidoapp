import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeImagen, MAX_BYTES_IMAGEN, prepararImagen } from '../src/utilidades/imagen';

const archivo = (tipo: string, bytes: number, nombre = 'foto.jpg'): File => {
  const f = new File(['x'], nombre, { type: tipo });
  Object.defineProperty(f, 'size', { value: bytes });
  return f;
};

/** Simula un navegador: la imagen mide 4000×3000 y el JPG pesa más cuanto mayor es la calidad y el tamaño del lienzo. */
function simularNavegador(opciones: { abre?: boolean; pesoPorPixel?: number } = {}): { lienzos: { ancho: number; alto: number; calidad: number[] }[]; cerrada: () => boolean } {
  const { abre = true, pesoPorPixel = 0.5 } = opciones;
  const lienzos: { ancho: number; alto: number; calidad: number[] }[] = [];
  let cerrada = false;
  vi.stubGlobal('createImageBitmap', async () => {
    if (!abre) throw new Error('no se puede abrir');
    return { width: 4000, height: 3000, close: () => { cerrada = true; } };
  });
  const original = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return original(tag);
    const registro = { ancho: 0, alto: 0, calidad: [] as number[] };
    lienzos.push(registro);
    return {
      set width(v: number) { registro.ancho = v; },
      get width() { return registro.ancho; },
      set height(v: number) { registro.alto = v; },
      get height() { return registro.alto; },
      getContext: () => ({ fillRect: () => undefined, drawImage: () => undefined, set fillStyle(_v: string) { /* nada */ } }),
      toBlob: (resolver: (b: Blob | null) => void, _tipo: string, calidad: number) => {
        registro.calidad.push(calidad);
        const peso = Math.round(registro.ancho * registro.alto * pesoPorPixel * calidad);
        const blob = new Blob(['x']);
        Object.defineProperty(blob, 'size', { value: peso });
        resolver(blob);
      },
    } as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
  return { lienzos, cerrada: () => cerrada };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('preparar la foto para subirla', () => {
  it('una imagen JPG, PNG o WebP de hasta 2 MB se usa tal cual', async () => {
    const f = archivo('image/png', MAX_BYTES_IMAGEN, 'chica.png');
    expect(await prepararImagen(f)).toBe(f);
  });

  it('una foto pesada se achica (lado máximo 1600) y se baja la calidad hasta que entra en 2 MB', async () => {
    const { lienzos, cerrada } = simularNavegador();
    const resultado = await prepararImagen(archivo('image/jpeg', 9 * 1024 * 1024, 'IMG_0001.jpg'));
    expect(resultado.type).toBe('image/jpeg');
    expect(resultado.name).toBe('IMG_0001.jpg');
    expect(resultado.size).toBeLessThanOrEqual(MAX_BYTES_IMAGEN);
    // 4000×3000 → 1600×1200 (el lado más largo en 1600), sin pasar de 2 MB.
    expect(lienzos[0]).toMatchObject({ ancho: 1600, alto: 1200 });
    expect(cerrada()).toBe(true);
  });

  it('si bajar la calidad no alcanza, achica más la imagen', async () => {
    const { lienzos } = simularNavegador({ pesoPorPixel: 3 });
    const resultado = await prepararImagen(archivo('image/jpeg', 9 * 1024 * 1024));
    expect(resultado.size).toBeLessThanOrEqual(MAX_BYTES_IMAGEN);
    expect(lienzos.length).toBeGreaterThan(1);
    expect(lienzos[1]!.ancho).toBeLessThan(lienzos[0]!.ancho);
  });

  it('convierte otros formatos de imagen (por ejemplo, de la cámara) a JPG', async () => {
    simularNavegador();
    const resultado = await prepararImagen(archivo('image/heic', 1024 * 1024, 'IMG_0002.heic'));
    expect(resultado).toMatchObject({ name: 'IMG_0002.jpg', type: 'image/jpeg' });
  });

  it('avisa con un mensaje claro si no es una imagen, si el navegador no puede abrirla o si no se logra bajar de peso', async () => {
    await expect(prepararImagen(archivo('application/pdf', 1000, 'doc.pdf'))).rejects.toThrow('Elegí una imagen');
    simularNavegador({ abre: false });
    await expect(prepararImagen(archivo('image/heic', 5 * 1024 * 1024))).rejects.toBeInstanceOf(ErrorDeImagen);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    simularNavegador({ pesoPorPixel: 1000 });
    await expect(prepararImagen(archivo('image/jpeg', 9 * 1024 * 1024))).rejects.toThrow('No se pudo bajar la imagen a 2 MB');
  });
});
