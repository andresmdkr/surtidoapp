import { env } from '../config/env.js';
import { ErrorInterprete } from './interprete-de-pedidos.js';

/** Un bloque de contenido de un mensaje de la API de Anthropic (texto, pedido de herramienta o resultado de herramienta). */
export type BloqueIA =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

export interface MensajeIA {
  role: 'user' | 'assistant';
  content: string | BloqueIA[];
}

export interface HerramientaIA {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface PedidoIA {
  system: string;
  messages: MensajeIA[];
  tools: HerramientaIA[];
  /** `any`: el modelo tiene que usar alguna herramienta en cada vuelta. */
  tool_choice?: { type: 'any' } | { type: 'auto' } | { type: 'tool'; name: string };
  max_tokens?: number;
}

export interface RespuestaIA {
  content: BloqueIA[];
  stop_reason: string | null;
}

/** Cliente de la API de mensajes de Anthropic (Claude): una consulta, con herramientas. Las pruebas ponen uno de mentira. */
export interface ClienteIA {
  /** false si no hay clave de la API: las funciones que dependen de la IA no se ofrecen. */
  disponible: boolean;
  mensajes(pedido: PedidoIA): Promise<RespuestaIA>;
}

export const clienteIANulo: ClienteIA = {
  disponible: false,
  async mensajes() {
    throw new ErrorInterprete('RECHAZADO', 'La inteligencia artificial no está activada en el servidor.');
  },
};

interface Opciones {
  clave: string;
  modelo: string;
  workspaceId?: string | undefined;
  /** Para las pruebas. */
  fetchFn?: typeof fetch;
}

export function crearClienteAnthropic({ clave, modelo, workspaceId, fetchFn = fetch }: Opciones): ClienteIA {
  return {
    disponible: true,
    async mensajes(pedido) {
      let respuesta: Response;
      try {
        respuesta = await fetchFn('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01', ...(workspaceId ? { 'anthropic-workspace-id': workspaceId } : {}) },
          body: JSON.stringify({ model: modelo, max_tokens: pedido.max_tokens ?? 2000, system: pedido.system, messages: pedido.messages, tools: pedido.tools, tool_choice: pedido.tool_choice ?? { type: 'auto' } }),
          signal: AbortSignal.timeout(40_000),
        });
      } catch {
        throw new ErrorInterprete('SIN_CONEXION', 'No se pudo consultar al asistente. Probá de nuevo en un momento.');
      }
      if (!respuesta.ok) {
        const detalle = await respuesta.text().catch(() => '');
        throw new ErrorInterprete('RECHAZADO', `El asistente rechazó la consulta (${respuesta.status}): ${detalle.slice(0, 200)}`);
      }
      const cuerpo = (await respuesta.json().catch(() => null)) as { content?: BloqueIA[]; stop_reason?: string | null } | null;
      if (!cuerpo || !Array.isArray(cuerpo.content)) throw new ErrorInterprete('RESPUESTA_INVALIDA', 'El asistente devolvió una respuesta que no se pudo entender.');
      return { content: cuerpo.content, stop_reason: cuerpo.stop_reason ?? null };
    },
  };
}

/** El cliente real si hay clave de la API configurada; si no, uno nulo. */
export function crearClienteIADesdeEntorno(): ClienteIA {
  const clave = env.ANTHROPIC_API_KEY?.trim();
  return clave ? crearClienteAnthropic({ clave, modelo: env.ANTHROPIC_MODELO, workspaceId: env.ANTHROPIC_WORKSPACE_ID?.trim() || undefined }) : clienteIANulo;
}
