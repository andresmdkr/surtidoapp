import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { obtenerCapacidadesDelAsistente, preguntarAlAsistente, type RespuestaDelAsistente, type TurnoDelHistorial } from '../../api/asistente';
import { ErrorApi } from '../../api/cliente';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { Encabezado } from '../../layout/Encabezado';
import { useDictado } from '../../utilidades/useDictado';
import { alCambiarConversacion, cargarConversacion, conversacionNueva, esperandoRespuesta, guardarConversacion } from './conversacion';
import { useEsMovil } from '../../utilidades/useEsMovil';

const EJEMPLOS = [
  '¿Cómo vendimos esta semana comparado con la semana pasada?',
  '¿A quién le tengo que cobrar primero?',
  '¿Qué comercios dejaron de pedir?',
  '¿Qué productos se me están por acabar?',
  '¿Cuáles son los 5 productos más vendidos del mes?',
  '¿Qué zona vende más?',
];

/** Varias líneas en blanco seguidas quedan en una sola (un mensaje con muchos saltos no tiene que ocupar media pantalla). */
const sinHuecos = (texto: string): string => texto.replace(/\n{3,}/g, '\n\n').trim();

/** Una respuesta del asistente: el mensaje, la tabla con el detalle y de dónde salieron los datos. */
function Respuesta({ respuesta, onSeguir }: { respuesta: RespuestaDelAsistente; onSeguir: (pregunta: string) => void }) {
  const { tiene } = useAuth();
  const puedeAbrirComercios = tiene('comercios:ver');
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-3 rounded-tarjeta rounded-tl-[6px] bg-suave-2 p-4 [overflow-wrap:anywhere] lg:border lg:border-linea lg:bg-transparent">
      <p className="m-0 text-[14px] leading-relaxed whitespace-pre-line lg:text-[14.5px]">{sinHuecos(respuesta.mensaje)}</p>

      {respuesta.tabla && (
        <div className="flex flex-col gap-1.5">
          {respuesta.tabla.titulo && <span className="min-w-0 text-[12.5px] font-semibold text-tinta-2">{respuesta.tabla.titulo}</span>}
          <div className="max-w-full overflow-x-auto rounded-chico border border-linea bg-superficie">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  {respuesta.tabla.columnas.map((c, i) => (
                    <th key={i} className="border-b border-linea bg-suave-2 px-3 py-2 text-left text-[11.5px] font-semibold tracking-[0.04em] whitespace-nowrap text-apagado uppercase">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {respuesta.tabla.filas.map((f, i) => (
                  <tr key={i} className="border-b border-linea-2 last:border-b-0">
                    {f.celdas.map((celda, j) => (
                      <td key={j} className="px-3 py-2 whitespace-nowrap">
                        {j === 0 && f.comercioId !== null && puedeAbrirComercios ? (
                          <Link to={`/comercios/${f.comercioId}`} className="font-semibold">
                            {celda}
                          </Link>
                        ) : (
                          celda
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {respuesta.consultadas.length > 0 && (
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px] text-apagado">
          <Icono nombre="check" tamano={12} grosor={2.4} />
          Consulté: {respuesta.consultadas.join(' · ')}
        </p>
      )}

      {respuesta.seguimientos.length > 0 && (
        <div role="group" aria-label="Preguntas sugeridas" className="flex flex-wrap gap-1.5">
          {respuesta.seguimientos.map((s) => (
            <button key={s} type="button" onClick={() => onSeguir(s)} className="min-h-9 max-w-full cursor-pointer rounded-[18px] border border-borde-2 bg-superficie px-3 py-1 text-left text-[12.5px] font-medium text-tinta-2 transition-colors hover:bg-suave-2">
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * «Preguntale a tu distribuidora»: una conversación con los datos del negocio (ventas, cobranzas, stock, comercios). Las
 * respuestas salen de consultas de solo lectura al sistema; el asistente muestra de dónde sacó cada dato.
 */
export function AsistentePagina() {
  const { perfil } = useAuth();
  const usuarioId = perfil?.id ?? 0;
  const capacidades = useQuery({ queryKey: ['asistente', 'capacidades'], queryFn: obtenerCapacidadesDelAsistente, staleTime: 300_000 });
  // La conversación vive en el dispositivo (por persona): al ir a otra pantalla y volver, o al recargar, sigue donde estaba, con lo
  // que se estaba escribiendo y hasta con la respuesta que llegó mientras se estaba en otro lado.
  const [guardada, setGuardada] = useState(() => cargarConversacion(usuarioId));
  const [texto, setTexto] = useState(guardada.borrador);
  const [error, setError] = useState<string | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  const caja = useRef<HTMLTextAreaElement>(null);
  const formulario = useRef<HTMLFormElement>(null);
  const esMovil = useEsMovil();
  const turnos = guardada.turnos;
  const esperando = guardada.esperandoDesde !== null;

  useEffect(() => alCambiarConversacion(() => setGuardada(cargarConversacion(usuarioId))), [usuarioId]);

  const escribir = (valor: string): void => {
    setTexto(valor);
    guardarConversacion(usuarioId, { ...cargarConversacion(usuarioId), borrador: valor }, false);
  };
  const dictado = useDictado((dicho) => escribir(`${texto.trim()}${texto.trim() ? ' ' : ''}${dicho}`));

  const preguntar = useMutation({
    mutationFn: ({ pregunta, historial }: { pregunta: string; historial: TurnoDelHistorial[]; conversacion: number; usuarioId: number }) => preguntarAlAsistente(pregunta, historial),
    // Estas funciones solo tocan lo guardado: la respuesta se registra aunque la persona haya cambiado de pantalla mientras esperaba.
    onSuccess: (respuesta, { conversacion: id, usuarioId: de }) => {
      const actual = cargarConversacion(de);
      if (actual.id !== id) return; // se empezó otra conversación mientras tanto
      guardarConversacion(de, { ...actual, turnos: [...actual.turnos, { tipo: 'respuesta', respuesta }], esperandoDesde: null });
      setError(null);
    },
    onError: (e, { conversacion: id, usuarioId: de }) => {
      const actual = cargarConversacion(de);
      if (actual.id !== id) return;
      guardarConversacion(de, { ...actual, esperandoDesde: null });
      setError(e instanceof ErrorApi ? e.message : 'No se pudo consultar al asistente. Revisá tu conexión e intentá de nuevo.');
    },
  });

  // La caja crece a medida que se escribe o se dicta, hasta un máximo; pasado eso se desliza por dentro (sin barra a la vista).
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    if (fin.current) fin.current.style.height = esMovil && formulario.current ? `${formulario.current.offsetHeight + 72}px` : '';
  }, [texto, esMovil]);

  // En el celular, el teclado achica la pantalla (y no se superpone), así el cuadro de escritura queda justo arriba del teclado.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    if (!meta) return;
    const original = meta.content;
    if (!original.includes('interactive-widget')) meta.content = `${original}, interactive-widget=resizes-content`;
    return () => {
      meta.content = original;
    };
  }, []);

  // Siempre se ve lo último de la conversación.
  useEffect(() => {
    fin.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [turnos.length, esperando]);

  const enviar = (pregunta: string): void => {
    const limpia = pregunta.trim();
    if (limpia.length < 2 || esperando) return;
    const actual = cargarConversacion(usuarioId);
    const historial: TurnoDelHistorial[] = actual.turnos.map((t) => (t.tipo === 'pregunta' ? { rol: 'usuario', texto: t.texto } : { rol: 'asistente', texto: t.respuesta.mensaje }));
    guardarConversacion(usuarioId, esperandoRespuesta({ ...actual, turnos: [...actual.turnos, { tipo: 'pregunta', texto: limpia }], borrador: '' }));
    setTexto('');
    setError(null);
    if (esMovil) caja.current?.blur(); // en el celular se baja el teclado para leer la respuesta
    preguntar.mutate({ pregunta: limpia, historial: historial.slice(-8), conversacion: actual.id, usuarioId });
  };

  const empezarDeNuevo = (): void => {
    guardarConversacion(usuarioId, conversacionNueva(cargarConversacion(usuarioId).id + 1));
    setTexto('');
    setError(null);
  };

  if (capacidades.data && !capacidades.data.disponible) {
    return (
      <>
        <Encabezado titulo="Asistente" subtitulo="Preguntale a tus datos: ventas, cobranzas, stock y comercios." />
        <EstadoVacio icono="info" titulo="El asistente todavía no está activado">
          Para usarlo, el administrador del sistema tiene que cargar la clave de la API de Anthropic en el servidor (variable ANTHROPIC_API_KEY).
        </EstadoVacio>
      </>
    );
  }

  return (
    // En la computadora la pantalla es un chat: lo anterior se desliza y el cuadro de escritura queda abajo. En el celular, la página se desliza y el cuadro queda fijo sobre la barra de abajo.
    <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1 lg:shrink!">
      <Encabezado titulo="Asistente" subtitulo="Preguntale a tus datos: ventas, cobranzas, stock y comercios." />

      <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
        <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4">
          {turnos.length === 0 && (
            <section aria-label="Ejemplos" className="flex flex-col gap-3 rounded-grande bg-acento-fondo/50 p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-acento text-white">
                  <Icono nombre="chispa" tamano={18} grosor={2} />
                </span>
                <div className="flex min-w-0 flex-col">
                  <h2 className="m-0 text-[16px] font-bold">¿Qué querés saber de tu distribuidora?</h2>
                  <p className="m-0 text-[12.5px] text-apagado">Respondo con los datos reales del sistema. Probá con alguna de estas:</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {EJEMPLOS.map((e) => (
                  <button key={e} type="button" onClick={() => enviar(e)} className="min-h-10 cursor-pointer rounded-[20px] border border-borde-2 bg-superficie px-3.5 py-1.5 text-left text-[13px] font-medium text-tinta-2 transition-colors hover:bg-suave-2">
                    {e}
                  </button>
                ))}
              </div>
            </section>
          )}

          <ol aria-label="Conversación" className="m-0 flex list-none flex-col gap-3 p-0">
            {turnos.map((t, i) => (
              <li key={i} className={t.tipo === 'pregunta' ? 'flex min-w-0 justify-end' : 'flex min-w-0 items-start justify-start gap-2.5'}>
                {t.tipo === 'pregunta' ? (
                  <p className="m-0 max-w-[85%] min-w-0 rounded-tarjeta rounded-tr-[6px] bg-acento px-4 py-2.5 text-[14.5px] leading-snug whitespace-pre-line text-white [overflow-wrap:anywhere]">{sinHuecos(t.texto)}</p>
                ) : (
                  <>
                    <span aria-hidden="true" className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-acento text-white">
                      <Icono nombre="chispa" tamano={16} grosor={2} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <Respuesta respuesta={t.respuesta} onSeguir={enviar} />
                    </div>
                  </>
                )}
              </li>
            ))}
            {esperando && (
              <li className="flex items-start gap-2.5" role="status" aria-label="Consultando tus datos">
                <span aria-hidden="true" className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-acento text-white">
                  <Icono nombre="chispa" tamano={16} grosor={2} />
                </span>
                <span className="flex items-center gap-2 rounded-tarjeta bg-suave-2 px-4 py-3 text-[13px] text-apagado">
                  <span aria-hidden="true" className="flex gap-1">
                    <span className="size-2 animate-pulse rounded-full bg-acento" />
                    <span className="size-2 animate-pulse rounded-full bg-acento [animation-delay:150ms]" />
                    <span className="size-2 animate-pulse rounded-full bg-acento [animation-delay:300ms]" />
                  </span>
                  Consultando tus datos…
                </span>
              </li>
            )}
          </ol>
          {error && <Alerta tipo="error">{error}</Alerta>}
          {turnos.length > 0 && (
            <button type="button" onClick={empezarDeNuevo} className="w-fit cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-apagado underline hover:text-error">
              Empezar una conversación nueva
            </button>
          )}
          <div ref={fin} aria-hidden="true" className="h-40 lg:h-2" />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        ref={formulario}
        className="fixed inset-x-0 bottom-[calc(59px+env(safe-area-inset-bottom))] z-20 border-t border-linea bg-superficie px-4 py-3 has-[textarea:focus]:bottom-0 has-[textarea:focus]:pb-[calc(12px+env(safe-area-inset-bottom))] lg:static lg:border-0 lg:p-0"
      >
        <div className="mx-auto flex w-full max-w-3xl items-end gap-2 lg:rounded-[26px] lg:border lg:border-borde lg:bg-superficie lg:p-2 lg:shadow-suave">
          <label htmlFor="pregunta-asistente" className="sr-only">
            Tu pregunta
          </label>
          <textarea
            id="pregunta-asistente"
            ref={caja}
            value={texto}
            onChange={(e) => escribir(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !esMovil) {
                e.preventDefault();
                enviar(texto);
              }
            }}
            maxLength={500}
            rows={1}
            placeholder="Preguntale a tus datos…"
            className="min-h-12 flex-1 resize-none overflow-y-auto rounded-[24px] border border-borde bg-suave-2 px-4 py-3 text-[15px] leading-snug [scrollbar-width:none] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:min-h-11 lg:rounded-[20px] lg:border-0 lg:bg-transparent lg:py-2.5 lg:text-[14px] lg:focus:ring-0 [&::-webkit-scrollbar]:hidden"
          />
          {dictado.disponible && (
            <button
              type="button"
              onClick={dictado.alternar}
              onPointerDown={(e) => e.preventDefault()}
              aria-label={dictado.escuchando ? 'Dejar de escuchar' : 'Preguntar con la voz'}
              aria-pressed={dictado.escuchando}
              className={`flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 transition-colors lg:size-11 ${dictado.escuchando ? 'animate-pulse bg-error text-white' : 'bg-acento-fondo text-acento'}`}
            >
              <Icono nombre="microfono" tamano={20} grosor={2} />
            </button>
          )}
          <Boton type="submit" onPointerDown={(e) => e.preventDefault()} className="size-12 shrink-0 rounded-full p-0! lg:size-11" disabled={texto.trim().length < 2 || esperando} aria-label="Enviar la pregunta">
            <Icono nombre="flecha" tamano={20} grosor={2.2} className="-rotate-90" />
          </Boton>
        </div>
        {texto.length >= 400 && <p className="mx-auto mt-1.5 mb-0 w-full max-w-3xl text-right text-[11.5px] text-apagado">{texto.length}/500</p>}
        {dictado.escuchando && (
          <p role="status" className="mx-auto mt-2 mb-0 w-full max-w-3xl text-center text-[12.5px] font-semibold text-error">
            Te escucho… tocá el micrófono cuando termines.
          </p>
        )}
      </form>
    </div>
  );
}
