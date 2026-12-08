import path from 'node:path';
import { config } from 'dotenv';
import { z } from 'zod';

// El .env vive en la raíz del monorepo (dos niveles arriba de src/ o dist/).
config({ path: path.resolve(import.meta.dirname, '../../../.env') });

// Solo para pruebas automáticas: nunca se usa fuera de NODE_ENV=test.
const SECRETO_DE_PRUEBA = 'secreto-solo-para-pruebas-automaticas-0123456789abcdef';

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z
    .string({ required_error: 'Falta DATABASE_URL' })
    .url()
    .refine((u) => /^postgres(ql)?:\/\//.test(u), 'DATABASE_URL debe ser una URL de PostgreSQL'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  /** Clave para firmar los tokens de acceso (mínimo 32 caracteres). */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres').optional(),
  /** Minutos de vida del token de acceso. */
  ACCESS_TTL_MIN: z.coerce.number().int().min(1).max(120).default(15),
  /** Días de vida de cada refresh token (se renueva en cada uso). */
  REFRESH_TTL_DIAS: z.coerce.number().int().min(1).max(90).default(7),
  /** Días máximos de una sesión, aunque se siga renovando. */
  SESION_MAX_DIAS: z.coerce.number().int().min(1).max(365).default(30),
  /** Poner en true detrás de un proxy inverso (nginx, un PaaS) para ver la IP real del cliente. */
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Carpeta donde se guardan las imágenes subidas (por defecto backend/uploads). */
  UPLOADS_DIR: z.string().optional(),
  /** Dirección del frontend, para armar los enlaces de los emails. */
  URL_FRONTEND: z.string().url().optional(),
  /** Correo saliente (SMTP). Sin SMTP_HOST los emails se escriben en el log (solo desarrollo). */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** Remitente de los emails, por ejemplo: SurtidoAPP <avisos@midominio.com>. */
  SMTP_FROM: z.string().optional(),
  /** Correo por la API web de Brevo (alternativa al SMTP, que algunos servidores bloquean). Tiene prioridad sobre SMTP. */
  BREVO_API_KEY: z.string().optional(),
  /** Email remitente verificado en Brevo. */
  BREVO_REMITENTE: z.string().email().optional(),
  BREVO_REMITENTE_NOMBRE: z.string().default('SurtidoAPP'),
  /** Google Maps: clave para el navegador (se muestra el mapa; restringirla por dirección web). */
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  /** Clave de servidor para buscar direcciones (Geocoding). Si no se indica, se usa la anterior. */
  GOOGLE_MAPS_SERVER_KEY: z.string().optional(),
  /** Aplica las migraciones pendientes al arrancar (recomendado en un servidor: es seguro repetirlo). */
  MIGRAR_AL_ARRANCAR: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Si la base está vacía al arrancar, la llena con los datos de ejemplo (demostración). Exige PASSWORD_DE_EJEMPLO. */
  DATOS_DE_EJEMPLO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Contraseña de los usuarios de ejemplo en un servidor (mínimo 10 caracteres). No es la de desarrollo. */
  PASSWORD_DE_EJEMPLO: z.string().min(10, 'PASSWORD_DE_EJEMPLO debe tener al menos 10 caracteres').optional(),
  /**
   * PELIGRO: al arrancar con un valor que todavía no se aplicó, BORRA TODA la base y la deja con la demostración mínima
   * (dueño conservado, una distribuidora con pocos datos). Se aplica una sola vez por valor: para repetirlo hay que cambiarlo.
   * Exige PASSWORD_DE_EJEMPLO. Después de usarlo conviene quitar la variable.
   */
  REINICIAR_DEMO_ID: z.string().min(3).max(60).optional(),
  /**
   * Al arrancar con un valor que todavía no se aplicó, SUMA (no borra nada) comercios y pedidos de ejemplo para ver cómo se
   * ve el reparto (varios preparados para hoy, uno atrasado, uno sin ubicar, etc.). Se aplica una sola vez por valor. Exige
   * PASSWORD_DE_EJEMPLO y que ya esté la demostración (usuarios admin@ y repartidor@marquez.test). Conviene quitarla después.
   */
  CARGAR_EJEMPLOS_DE_REPARTO_ID: z.string().min(3).max(60).optional(),
  /** Dueño de la plataforma: si todavía no existe, se crea al arrancar. La contraseña inicial obliga a cambiarla al entrar. */
  DUENO_EMAIL: z.string().email().optional(),
  DUENO_NOMBRE: z.string().min(2).default('Dueño de SurtidoAPP'),
  DUENO_PASSWORD_INICIAL: z.string().min(10, 'DUENO_PASSWORD_INICIAL debe tener al menos 10 caracteres').optional(),
  /** `simulado` (por defecto) no se conecta a ARCA; `real` usa los web services (homologación o producción según la distribuidora). */
  ARCA_MODO: z.enum(['simulado', 'real']).default('simulado'),
  /** Certificado y clave privada del emisor (archivos PEM fuera del repositorio). */
  ARCA_CERT_PATH: z.string().optional(),
  ARCA_KEY_PATH: z.string().optional(),
  /** Claves VAPID para las notificaciones push (generarlas con: npm run vapid). */
  /** Clave de la API de Anthropic (Claude) para el pedido por texto. Sin clave, la función no se ofrece. */
  ANTHROPIC_API_KEY: z.string().optional(),
  /** Modelo que interpreta los pedidos escritos. */
  ANTHROPIC_MODELO: z.string().default('claude-haiku-5-5'),
  /** Solo si la clave no está atada a un workspace (la API lo pide en ese caso): el id del workspace, «wrkspc_…». */
  ANTHROPIC_WORKSPACE_ID: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** Contacto del remitente push: mailto:alguien@dominio.com o una URL https. */
  VAPID_SUBJECT: z.string().default('mailto:admin@distribuidora-marquez.test'),
});

export type Env = Omit<z.infer<typeof esquema>, 'JWT_SECRET' | 'URL_FRONTEND' | 'UPLOADS_DIR'> & {
  JWT_SECRET: string;
  URL_FRONTEND: string;
  UPLOADS_DIR: string;
};

function cargarEnv(): Env {
  const resultado = esquema.safeParse(process.env);
  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Configuración inválida. Revisá el archivo .env (hay un ejemplo en .env.example):\n${detalle}`,
    );
  }
  const datos = resultado.data;
  const secreto = datos.JWT_SECRET ?? (datos.NODE_ENV === 'test' ? SECRETO_DE_PRUEBA : undefined);
  if (!secreto) {
    throw new Error(
      'Falta JWT_SECRET en el archivo .env. Generá uno con:\n' +
        '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
    );
  }
  return {
    ...datos,
    JWT_SECRET: secreto,
    URL_FRONTEND: datos.URL_FRONTEND ?? datos.CORS_ORIGIN.split(',')[0]!.trim(),
    UPLOADS_DIR: datos.UPLOADS_DIR ? path.resolve(datos.UPLOADS_DIR) : path.resolve(import.meta.dirname, '../../uploads'),
  };
}

export const env = cargarEnv();
