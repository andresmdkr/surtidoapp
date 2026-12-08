import { useCallback, useEffect, useRef, useState } from 'react';

/** Lo mínimo del reconocimiento de voz del navegador (Chrome y Android lo tienen; en otros no existe). */
interface Reconocimiento {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((evento: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((evento: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

const crearReconocimiento = (): Reconocimiento | null => {
  const ventana = window as unknown as { SpeechRecognition?: new () => Reconocimiento; webkitSpeechRecognition?: new () => Reconocimiento };
  const Clase = ventana.SpeechRecognition ?? ventana.webkitSpeechRecognition;
  return Clase ? new Clase() : null;
};

/**
 * Dictado por voz con el reconocimiento del navegador (español de Argentina). `alTexto` recibe cada frase a medida que se
 * dicta. Sigue escuchando hasta que la persona vuelve a tocar el micrófono: si el navegador lo corta por una pausa, se vuelve
 * a encender solo. Si el navegador no lo ofrece, `disponible` es false y no hay que mostrar el micrófono.
 */
export function useDictado(alTexto: (texto: string) => void): { disponible: boolean; escuchando: boolean; alternar: () => void } {
  const [escuchando, setEscuchando] = useState(false);
  const [disponible] = useState(() => typeof window !== 'undefined' && Boolean(crearReconocimiento()));
  const reconocimiento = useRef<Reconocimiento | null>(null);
  /** Lo que quiere la persona: seguir escuchando hasta que lo corte ella. */
  const quiere = useRef(false);
  const destino = useRef(alTexto);
  useEffect(() => {
    destino.current = alTexto;
  });
  useEffect(
    () => () => {
      quiere.current = false;
      reconocimiento.current?.stop();
    },
    [],
  );

  const alternar = useCallback(() => {
    if (quiere.current) {
      quiere.current = false;
      setEscuchando(false);
      reconocimiento.current?.stop();
      return;
    }
    const r = crearReconocimiento();
    if (!r) return;
    r.lang = 'es-AR';
    r.interimResults = false;
    r.continuous = true;
    r.onresult = (evento) => {
      // Solo lo nuevo y ya terminado de cada frase (el navegador repite lo anterior en la lista de resultados).
      let dicho = '';
      for (let i = evento.resultIndex; i < evento.results.length; i++) {
        const resultado = evento.results[i];
        if (resultado?.isFinal !== false) dicho += ` ${resultado?.[0]?.transcript ?? ''}`;
      }
      dicho = dicho.trim();
      if (dicho) destino.current(dicho);
    };
    // El navegador corta solo tras una pausa: si la persona no lo cortó, se vuelve a encender.
    r.onend = () => {
      if (!quiere.current) return;
      try {
        r.start();
      } catch {
        quiere.current = false;
        setEscuchando(false);
      }
    };
    r.onerror = (evento) => {
      // Un silencio largo o un corte del navegador no son un error: se sigue escuchando. Si no hay permiso o falla de verdad, se corta.
      if (evento?.error === 'no-speech' || evento?.error === 'aborted') return;
      quiere.current = false;
      setEscuchando(false);
    };
    reconocimiento.current = r;
    quiere.current = true;
    setEscuchando(true);
    r.start();
  }, []);

  return { disponible, escuchando, alternar };
}
