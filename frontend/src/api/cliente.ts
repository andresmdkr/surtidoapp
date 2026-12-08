/**
 * Cliente HTTP de la API.
 *
 * - El token de acceso vive solo en memoria (no en localStorage): un script malicioso no puede robarlo.
 * - La sesión se mantiene con una cookie httpOnly que el navegador manda sola al renovar.
 * - Si una petición falla por token vencido, se renueva la sesión y se reintenta una vez.
 * - Las renovaciones están SERIALIZADAS: aunque lleguen varias a la vez, se hace una sola. El servidor
 *   usa tokens de renovación de un solo uso, y dos renovaciones simultáneas se verían como un robo.
 */

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';

export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalles?: { campo: string; mensaje: string }[],
  ) {
    super(mensaje);
    this.name = 'ErrorApi';
  }
}

let tokenAcceso: string | null = null;
let renovando: Promise<boolean> | null = null;
let alExpirarSesion: ((aviso?: string) => void) | null = null;

export function fijarTokenAcceso(token: string | null): void {
  tokenAcceso = token;
}

/** Token de acceso actual (para autenticar la conexión en tiempo real). */
export function tokenAccesoActual(): string | null {
  return tokenAcceso;
}

export function hayTokenAcceso(): boolean {
  return tokenAcceso !== null;
}

/** Registra qué hacer cuando la sesión ya no se puede renovar (por ejemplo, volver al login). */
export function alExpirarLaSesion(callback: ((aviso?: string) => void) | null): void {
  alExpirarSesion = callback;
}

let motivoSinServicio: string | null = null;

/** Si la última renovación falló porque la distribuidora está suspendida o de baja, el mensaje para mostrar en el ingreso. */
export function motivoDeSinServicio(): string | null {
  return motivoSinServicio;
}

/** Cierra la sesión en pantalla explicando que el servicio fue suspendido (si la última renovación falló por eso). */
export function cerrarSiSinServicio(): void {
  if (motivoSinServicio) alExpirarSesion?.(motivoSinServicio);
}

/** Pide un token de acceso nuevo con la cookie de sesión. Devuelve false si no hay sesión válida. */
export function renovarSesion(): Promise<boolean> {
  renovando ??= (async () => {
    try {
      const respuesta = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!respuesta.ok) {
        tokenAcceso = null;
        const error = respuesta.status === 403 ? await aError(respuesta) : null;
        // Un fallo posterior (la cookie ya se descartó) no borra el motivo: solo una sesión exitosa lo hace.
        if (error?.codigo === 'DISTRIBUIDORA_SIN_SERVICIO') motivoSinServicio = error.message;
        return false;
      }
      motivoSinServicio = null;
      const datos = (await respuesta.json()) as { accessToken: string };
      tokenAcceso = datos.accessToken;
      return true;
    } catch {
      return false;
    } finally {
      renovando = null;
    }
  })();
  return renovando;
}

interface Opciones {
  metodo?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  cuerpo?: unknown;
  /** Archivo para mandar tal cual (por ejemplo, una imagen), con su tipo. Reemplaza a `cuerpo`. */
  archivo?: { datos: Blob; tipo: string };
  /** No intentar renovar la sesión si responde 401 (login, refresh, etc.). */
  sinRenovar?: boolean;
}

async function ejecutar(ruta: string, { metodo = 'GET', cuerpo, archivo }: Opciones): Promise<Response> {
  const cabeceras: Record<string, string> = { Accept: 'application/json' };
  if (archivo) cabeceras['Content-Type'] = archivo.tipo;
  else if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (tokenAcceso) cabeceras.Authorization = `Bearer ${tokenAcceso}`;
  try {
    return await fetch(`${BASE}${ruta}`, {
      method: metodo,
      headers: cabeceras,
      credentials: 'include',
      ...(archivo ? { body: archivo.datos } : cuerpo !== undefined ? { body: JSON.stringify(cuerpo) } : {}),
    });
  } catch {
    throw new ErrorApi(0, 'SIN_CONEXION', 'No hay conexión con el servidor. Revisá tu internet e intentá de nuevo.');
  }
}

async function aError(respuesta: Response): Promise<ErrorApi> {
  try {
    const cuerpo = (await respuesta.json()) as {
      error?: { codigo?: string; mensaje?: string; detalles?: { campo: string; mensaje: string }[] };
    };
    return new ErrorApi(
      respuesta.status,
      cuerpo.error?.codigo ?? 'ERROR',
      cuerpo.error?.mensaje ?? 'Ocurrió un error inesperado',
      cuerpo.error?.detalles,
    );
  } catch {
    return new ErrorApi(respuesta.status, 'ERROR', 'Ocurrió un error inesperado');
  }
}

export async function pedir<T>(ruta: string, opciones: Opciones = {}): Promise<T> {
  let respuesta = await ejecutar(ruta, opciones);

  if (respuesta.status === 401 && !opciones.sinRenovar) {
    const error = await aError(respuesta.clone());
    if (error.codigo === 'NO_AUTENTICADO') {
      if (await renovarSesion()) {
        respuesta = await ejecutar(ruta, opciones);
      } else {
        alExpirarSesion?.();
        throw error;
      }
    }
  }

  if (respuesta.status === 403 && !opciones.sinRenovar) await avisarSiSinServicio(respuesta);
  if (!respuesta.ok) throw await aError(respuesta);
  if (respuesta.status === 204) return undefined as T;
  return (await respuesta.json()) as T;
}

/** Si la distribuidora fue suspendida o dada de baja con la sesión abierta, se cierra la sesión y se explica por qué. */
async function avisarSiSinServicio(respuesta: Response): Promise<void> {
  const error = await aError(respuesta.clone());
  if (error.codigo === 'DISTRIBUIDORA_SIN_SERVICIO') {
    tokenAcceso = null;
    alExpirarSesion?.(error.message);
  }
}

/** Descarga un archivo (por ejemplo, el PDF de una factura) con la sesión actual; renueva la sesión si hace falta. */
export async function pedirArchivo(ruta: string): Promise<Blob> {
  let respuesta = await ejecutar(ruta, {});
  if (respuesta.status === 401) {
    const error = await aError(respuesta.clone());
    if (error.codigo === 'NO_AUTENTICADO') {
      if (await renovarSesion()) respuesta = await ejecutar(ruta, {});
      else {
        alExpirarSesion?.();
        throw error;
      }
    }
  }
  if (!respuesta.ok) throw await aError(respuesta);
  return respuesta.blob();
}
