import { describe, expect, it, vi } from 'vitest';
import type { RespuestaDelAsistente } from '../src/api/asistente';
import { borrarConversaciones, cargarConversacion, conversacionNueva, ESPERA_MAXIMA_MS, esperandoRespuesta, guardarConversacion } from '../src/paginas/asistente/conversacion';

const RESPUESTA: RespuestaDelAsistente = { mensaje: 'Ok.', tabla: null, seguimientos: [], consultadas: [] };

describe('conversación del asistente guardada en el dispositivo', () => {
  it('guarda y recupera la conversación, el borrador y el número, separados por persona', () => {
    guardarConversacion(1, { ...conversacionNueva(3), turnos: [{ tipo: 'pregunta', texto: 'hola' }, { tipo: 'respuesta', respuesta: RESPUESTA }], borrador: 'a medio escribir' });
    const mia = cargarConversacion(1);
    expect(mia).toMatchObject({ id: 3, borrador: 'a medio escribir', esperandoDesde: null });
    expect(mia.turnos).toHaveLength(2);
    expect(cargarConversacion(2).turnos).toEqual([]); // otra persona del mismo dispositivo no ve la conversación
  });

  it('una conversación vacía no ocupa lugar, salvo que tenga número (para descartar respuestas viejas que lleguen tarde)', () => {
    guardarConversacion(1, conversacionNueva(0));
    expect(localStorage.getItem('asistente:conversacion:1')).toBeNull();
    guardarConversacion(1, conversacionNueva(4));
    expect(cargarConversacion(1).id).toBe(4);
  });

  it('descarta la conversación vieja, la espera que ya venció y los datos dañados, sin fallar', () => {
    vi.useFakeTimers();
    try {
      guardarConversacion(1, esperandoRespuesta({ ...conversacionNueva(1), turnos: [{ tipo: 'pregunta', texto: 'hola' }] }));
      expect(cargarConversacion(1).esperandoDesde).not.toBeNull();
      vi.advanceTimersByTime(ESPERA_MAXIMA_MS + 1000); // la respuesta no llegó nunca: deja de «esperar»
      expect(cargarConversacion(1)).toMatchObject({ esperandoDesde: null });
      expect(cargarConversacion(1).turnos).toHaveLength(1);
      vi.advanceTimersByTime(13 * 3_600_000); // pasaron más de 12 horas
      expect(cargarConversacion(1).turnos).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
    localStorage.setItem('asistente:conversacion:1', '{no es json');
    expect(cargarConversacion(1).turnos).toEqual([]);
    localStorage.setItem('asistente:conversacion:1', JSON.stringify({ turnos: 'raro' }));
    expect(cargarConversacion(1).turnos).toEqual([]);
  });

  it('al cerrar sesión se borran las conversaciones de todos (son datos del negocio)', () => {
    guardarConversacion(1, { ...conversacionNueva(1), turnos: [{ tipo: 'pregunta', texto: 'hola' }] });
    guardarConversacion(2, { ...conversacionNueva(1), turnos: [{ tipo: 'pregunta', texto: 'chau' }] });
    localStorage.setItem('otra-cosa', 'queda');
    borrarConversaciones();
    expect(cargarConversacion(1).turnos).toEqual([]);
    expect(cargarConversacion(2).turnos).toEqual([]);
    expect(localStorage.getItem('otra-cosa')).toBe('queda');
  });

  it('guarda como mucho las últimas 60 intervenciones', () => {
    guardarConversacion(1, { ...conversacionNueva(1), turnos: Array.from({ length: 80 }, (_, i) => ({ tipo: 'pregunta' as const, texto: `p${i}` })) });
    const guardada = cargarConversacion(1);
    expect(guardada.turnos).toHaveLength(60);
    expect(guardada.turnos[0]).toEqual({ tipo: 'pregunta', texto: 'p20' });
  });
});
