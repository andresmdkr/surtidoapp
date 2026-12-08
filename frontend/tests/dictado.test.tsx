import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDictado } from '../src/utilidades/useDictado';

type Evento = { resultIndex: number; results: (({ transcript: string })[] & { isFinal: boolean })[] };
const frase = (transcript: string, isFinal = true) => Object.assign([{ transcript }], { isFinal });

class Falso {
  static ultimo: Falso | null = null;
  lang = '';
  interimResults = true;
  continuous = false;
  arranques = 0;
  paradas = 0;
  onresult: ((e: Evento) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  constructor() {
    Falso.ultimo = this;
  }
  start(): void {
    this.arranques++;
  }
  stop(): void {
    this.paradas++;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  Falso.ultimo = null;
});

describe('dictado por voz', () => {
  it('no se ofrece si el navegador no reconoce la voz', () => {
    const { result } = renderHook(() => useDictado(() => undefined));
    expect(result.current.disponible).toBe(false);
  });

  it('escucha de corrido y en español, y sigue escuchando aunque el navegador se corte por una pausa, hasta que la persona lo corta', () => {
    vi.stubGlobal('webkitSpeechRecognition', Falso);
    const dicho: string[] = [];
    const { result } = renderHook(() => useDictado((t) => dicho.push(t)));
    expect(result.current.disponible).toBe(true);

    act(() => result.current.alternar());
    const r = Falso.ultimo!;
    expect(result.current.escuchando).toBe(true);
    expect(r).toMatchObject({ lang: 'es-AR', continuous: true, arranques: 1 });

    // El navegador corta solo (por una pausa): se vuelve a encender, sin que la persona haga nada.
    act(() => r.onend?.());
    expect(r.arranques).toBe(2);
    expect(result.current.escuchando).toBe(true);
    // Un silencio largo tampoco es un error.
    act(() => r.onerror?.({ error: 'no-speech' }));
    expect(result.current.escuchando).toBe(true);

    // La persona toca el micrófono: se corta y NO se vuelve a encender.
    act(() => result.current.alternar());
    expect(result.current.escuchando).toBe(false);
    expect(r.paradas).toBe(1);
    act(() => r.onend?.());
    expect(r.arranques).toBe(2);
  });

  it('agrega cada frase una sola vez (no repite lo ya dictado) y solo las terminadas', () => {
    vi.stubGlobal('webkitSpeechRecognition', Falso);
    const dicho: string[] = [];
    const { result } = renderHook(() => useDictado((t) => dicho.push(t)));
    act(() => result.current.alternar());
    const r = Falso.ultimo!;
    act(() => r.onresult?.({ resultIndex: 0, results: [frase('dos yerbas')] }));
    // El navegador manda la lista completa con la frase nueva al final: solo se toma lo nuevo.
    act(() => r.onresult?.({ resultIndex: 1, results: [frase('dos yerbas'), frase('y tres alfajores')] }));
    act(() => r.onresult?.({ resultIndex: 2, results: [frase('dos yerbas'), frase('y tres alfajores'), frase('cuatro coca', false)] }));
    expect(dicho).toEqual(['dos yerbas', 'y tres alfajores']);
  });

  it('si no hay permiso o falla de verdad, se corta (no queda reintentando)', () => {
    vi.stubGlobal('webkitSpeechRecognition', Falso);
    const { result } = renderHook(() => useDictado(() => undefined));
    act(() => result.current.alternar());
    const r = Falso.ultimo!;
    act(() => r.onerror?.({ error: 'not-allowed' }));
    expect(result.current.escuchando).toBe(false);
    act(() => r.onend?.());
    expect(r.arranques).toBe(1);
  });
});
