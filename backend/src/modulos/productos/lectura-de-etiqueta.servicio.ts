import { z } from 'zod';
import { logger } from '../../config/logger.js';
import type { Pool } from '../../db/pool.js';
import { ErrorApp, conflicto, datosInvalidos } from '../../errores.js';
import type { UsuarioAutenticado } from '../../seguridad/tokens.js';
import { registrarAuditoria } from '../../servicios/auditoria.js';
import type { ClienteIA, HerramientaIA } from '../../servicios/anthropic.js';
import { ErrorInterprete } from '../../servicios/interprete-de-pedidos.js';
import { detectarImagen } from './imagenes.js';

const MAX_POR_HORA = 30;
const TIPO_POR_EXTENSION = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

export interface DatosLeidos {
  /** false si la foto no muestra un producto o no se puede leer. */
  legible: boolean;
  /** Qué pasó, en una frase, cuando no se pudo leer. */
  motivo: string | null;
  nombre: string | null;
  descripcion: string | null;
  categoriaId: number | null;
  /** Unidades por bulto si el envase lo dice (por ejemplo «pack x6»). */
  unidadesPorBulto: number | null;
}

const LEER: HerramientaIA = {
  name: 'leer_etiqueta',
  description: 'Entrega los datos del producto que se ven en la foto.',
  input_schema: {
    type: 'object',
    properties: {
      legible: { type: 'boolean', description: 'false si la foto no muestra un producto de venta (o es ilegible).' },
      motivo: { type: 'string', description: 'Solo si legible es false: qué problema hay, en una frase.' },
      nombre: { type: 'string', description: 'Nombre comercial completo como se vería en un catálogo: producto + marca + variante + contenido (por ejemplo «Yerba Mate Playadito Suave 1 kg»). Respetá mayúsculas de título.' },
      descripcion: { type: 'string', description: 'Una frase corta con lo que dice el envase (variedad, tipo, contenido). Sin promociones ni inventos.' },
      categoria: { type: 'string', description: 'La categoría que mejor corresponde, copiada EXACTAMENTE de la lista dada; omitila si ninguna corresponde.' },
      unidadesPorBulto: { type: 'integer', description: 'Solo si el envase indica cuántas unidades trae (pack x6, caja x12). Si no lo dice, omitilo.' },
    },
    required: ['legible'],
  },
};

const esquemaLectura = z.object({
  legible: z.boolean(),
  motivo: z.string().trim().max(200).nullish(),
  nombre: z.string().trim().min(2).max(100).nullish(),
  descripcion: z.string().trim().max(300).nullish(),
  categoria: z.string().trim().max(100).nullish(),
  unidadesPorBulto: z.number().int().min(1).max(10_000).nullish(),
});

/**
 * Lee la etiqueta de un producto a partir de una foto y propone los datos de la ficha (nombre, descripción, categoría y
 * unidades por bulto). El modelo solo propone: la persona revisa y guarda. No se inventan precios, códigos ni stock.
 */
export class ServicioLecturaDeEtiqueta {
  private readonly usos = new Map<number, number[]>();

  constructor(
    private readonly pool: Pool,
    private readonly cliente: ClienteIA,
  ) {}

  get disponible(): boolean {
    return this.cliente.disponible;
  }

  async leer(actor: UsuarioAutenticado, imagen: Buffer, ip: string | null): Promise<DatosLeidos> {
    if (!this.cliente.disponible) throw conflicto('El asistente todavía no está activado.', 'ASISTENTE_NO_ACTIVADO');
    const tipo = detectarImagen(imagen);
    if (!tipo) throw datosInvalidos('Mandá una imagen JPG, PNG o WebP.');
    const ahora = Date.now();
    const recientes = (this.usos.get(actor.id) ?? []).filter((t) => ahora - t < 3_600_000);
    if (recientes.length >= MAX_POR_HORA) throw new ErrorApp(429, 'DEMASIADAS_CONSULTAS', 'Leíste muchas etiquetas seguidas. Probá de nuevo en un rato.');
    recientes.push(ahora);
    this.usos.set(actor.id, recientes);

    const { rows } = await this.pool.query('SELECT id, nombre FROM categorias WHERE distribuidora_id = $1 ORDER BY nombre', [actor.distribuidoraId]);
    const categorias = rows as { id: number; nombre: string }[];
    let respuesta;
    try {
      respuesta = await this.cliente.mensajes({
        system: `Sos un asistente de una distribuidora argentina que carga productos de almacén, bebidas, golosinas y limpieza. Mirás la foto de un producto (frente del envase o etiqueta) y completás los datos de su ficha. Usá SOLO lo que se lee o se ve en el envase: no inventes marcas, contenidos ni cantidades. Si la foto no muestra un producto o no se puede leer, respondé legible=false. Las categorías disponibles son: ${categorias.map((c) => `«${c.nombre}»`).join(', ') || '(ninguna)'}. Respondé llamando a «leer_etiqueta».`,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: TIPO_POR_EXTENSION[tipo.extension], data: imagen.toString('base64') } }, { type: 'text', text: 'Completá la ficha de este producto.' }] }],
        tools: [LEER],
        tool_choice: { type: 'tool', name: LEER.name },
        max_tokens: 600,
      });
    } catch (error) {
      if (error instanceof ErrorInterprete) {
        logger.warn({ err: error, codigo: error.codigo }, 'No se pudo leer la etiqueta');
        throw new ErrorApp(502, 'ASISTENTE_NO_DISPONIBLE', error.codigo === 'SIN_CONEXION' ? error.message : 'El asistente no pudo leer la foto ahora. Probá de nuevo en un rato.');
      }
      throw error;
    }
    const uso = respuesta.content.find((b) => b.type === 'tool_use' && b.name === LEER.name);
    const valido = esquemaLectura.safeParse(uso && uso.type === 'tool_use' ? uso.input : null);
    if (!valido.success) throw new ErrorApp(502, 'ASISTENTE_NO_DISPONIBLE', 'El asistente devolvió una lectura que no se pudo entender. Probá con otra foto.');
    const d = valido.data;
    // La categoría se valida contra las de la distribuidora (sin distinguir mayúsculas): una inventada se descarta.
    const categoria = d.categoria ? categorias.find((c) => c.nombre.toLowerCase() === d.categoria!.toLowerCase()) : undefined;
    const legible = d.legible && Boolean(d.nombre);
    await registrarAuditoria(this.pool, { distribuidoraId: actor.distribuidoraId, usuarioId: actor.id, accion: 'asistente.leer_etiqueta', entidad: 'producto', entidadId: null, datos: { legible }, ip });
    return {
      legible,
      motivo: legible ? null : (d.motivo ?? 'No se pudo leer un producto en la foto.'),
      nombre: legible ? (d.nombre ?? null) : null,
      descripcion: legible ? (d.descripcion || null) : null,
      categoriaId: legible ? (categoria?.id ?? null) : null,
      unidadesPorBulto: legible ? (d.unidadesPorBulto ?? null) : null,
    };
  }
}
