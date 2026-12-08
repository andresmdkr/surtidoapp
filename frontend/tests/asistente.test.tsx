import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RespuestaDelAsistente } from '../src/api/asistente';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const RESPUESTA: RespuestaDelAsistente = {
  mensaje: 'Hay 2 comercios con deuda vencida por $995.100. Empezaría por MiniMarket La Estrella.',
  tabla: {
    titulo: 'Deuda vencida (más atrasados primero)',
    columnas: ['Comercio', 'Vencido', 'Días de atraso'],
    filas: [
      { celdas: ['MiniMarket La Estrella', '$821.800', '16'], comercioId: 3 },
      { celdas: ['Nueva Era', '$173.300', '16'], comercioId: 20 },
    ],
  },
  seguimientos: ['¿Qué comercios dejaron de pedir?'],
  consultadas: ['Deudores', 'Resumen de cobranzas'],
};

function servidor(disponible = true, extra: Parameters<typeof instalarServidorFalso>[0] = {}, perfil = PERFIL_ADMIN) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
    'GET /asistente/capacidades': () => json({ disponible }),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === 'POST' && l.ruta === ruta).at(-1);

describe('asistente de gestión', () => {
  it('si el servidor no lo tiene activado, lo explica', async () => {
    servidor(false);
    renderizar('/asistente');
    expect(await screen.findByText('El asistente todavía no está activado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tu pregunta')).not.toBeInTheDocument();
  });

  it('al entrar ofrece preguntas de ejemplo; al tocar una responde con el mensaje, la tabla (con enlaces a los comercios) y de dónde sacó los datos', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor(true, { 'POST /asistente/preguntar': () => json(RESPUESTA), 'GET /comercios/3': () => json({}, 404) });
    renderizar('/asistente');
    const ejemplos = await screen.findByRole('region', { name: 'Ejemplos' });
    await user.click(within(ejemplos).getByRole('button', { name: '¿A quién le tengo que cobrar primero?' }));

    await waitFor(() => expect(ultima(llamadas, '/asistente/preguntar')?.cuerpo).toEqual({ pregunta: '¿A quién le tengo que cobrar primero?', historial: [] }));
    const conversacion = await screen.findByRole('list', { name: 'Conversación' });
    expect(await within(conversacion).findByText(/Hay 2 comercios con deuda vencida por \$995\.100/)).toBeInTheDocument();
    expect(within(conversacion).getByText('Deuda vencida (más atrasados primero)')).toBeInTheDocument();
    expect(within(conversacion).getByRole('link', { name: 'MiniMarket La Estrella' })).toHaveAttribute('href', '/comercios/3');
    expect(within(conversacion).getByText('$821.800')).toBeInTheDocument();
    expect(within(conversacion).getByText('Consulté: Deudores · Resumen de cobranzas')).toBeInTheDocument();
    // Ya con conversación, los ejemplos se van.
    expect(screen.queryByRole('region', { name: 'Ejemplos' })).not.toBeInTheDocument();
  });

  it('se puede seguir la conversación: las preguntas sugeridas y las escritas mandan lo anterior como contexto, y se puede empezar de nuevo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor(true, { 'POST /asistente/preguntar': () => json(RESPUESTA) });
    renderizar('/asistente');
    await user.type(await screen.findByLabelText('Tu pregunta'), '¿A quién cobro?{Enter}');
    await screen.findByText(/Hay 2 comercios con deuda vencida/);
    // Una pregunta sugerida.
    await user.click(screen.getByRole('button', { name: '¿Qué comercios dejaron de pedir?' }));
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/asistente/preguntar')).toHaveLength(2));
    expect(ultima(llamadas, '/asistente/preguntar')?.cuerpo).toEqual({
      pregunta: '¿Qué comercios dejaron de pedir?',
      historial: [{ rol: 'usuario', texto: '¿A quién cobro?' }, { rol: 'asistente', texto: RESPUESTA.mensaje }],
    });
    await waitFor(() => expect(screen.getAllByText(/Hay 2 comercios con deuda vencida/)).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'Empezar una conversación nueva' }));
    expect(screen.queryByRole('list', { name: 'Conversación' })?.children.length ?? 0).toBe(0);
    expect(screen.getByRole('region', { name: 'Ejemplos' })).toBeInTheDocument();
  });

  it('los textos larguísimos sin espacios se parten (no ensanchan la pantalla), y los saltos de línea de más se juntan', async () => {
    const user = userEvent.setup();
    const larga = 'x'.repeat(120);
    servidor(true, { 'POST /asistente/preguntar': () => json({ ...RESPUESTA, mensaje: `Hola ${larga}\n\n\n\n\nChau`, seguimientos: [larga] }) });
    renderizar('/asistente');
    await user.type(await screen.findByLabelText('Tu pregunta'), `${'q'.repeat(200)}{Enter}`);
    const conversacion = await screen.findByRole('list', { name: 'Conversación' });
    const burbuja = await within(conversacion).findByText('q'.repeat(200));
    expect(burbuja).toHaveClass('[overflow-wrap:anywhere]');
    const mensaje = await within(conversacion).findByText(/Hola x+/);
    expect(mensaje.parentElement).toHaveClass('[overflow-wrap:anywhere]');
    expect(mensaje.textContent).toBe(`Hola ${larga}\n\nChau`); // los cuatro saltos seguidos quedaron en dos
    expect(within(conversacion).getByRole('button', { name: larga })).toHaveClass('max-w-full');
  });

  it('la conversación y lo que se estaba escribiendo siguen ahí al ir a otra pantalla y volver (o al recargar)', async () => {
    const user = userEvent.setup();
    servidor(true, { 'POST /asistente/preguntar': () => json(RESPUESTA) });
    const { unmount } = renderizar('/asistente');
    await user.type(await screen.findByLabelText('Tu pregunta'), '¿A quién cobro?{Enter}');
    await screen.findByText(/Hay 2 comercios con deuda vencida/);
    await user.type(screen.getByLabelText('Tu pregunta'), 'y después qué');
    unmount(); // la persona se fue a otra pantalla

    servidor(true, { 'POST /asistente/preguntar': () => json(RESPUESTA) });
    renderizar('/asistente');
    const conversacion = await screen.findByRole('list', { name: 'Conversación' });
    expect(within(conversacion).getByText('¿A quién cobro?')).toBeInTheDocument();
    expect(within(conversacion).getByText(/Hay 2 comercios con deuda vencida/)).toBeInTheDocument();
    expect(screen.getByLabelText('Tu pregunta')).toHaveValue('y después qué'); // el borrador también
    expect(screen.queryByRole('region', { name: 'Ejemplos' })).not.toBeInTheDocument();
    // «Empezar una conversación nueva» la borra también de lo guardado.
    await user.click(screen.getByRole('button', { name: 'Empezar una conversación nueva' }));
    expect(screen.getByRole('region', { name: 'Ejemplos' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tu pregunta')).toHaveValue('');
  });

  it('si la persona se va a otra pantalla mientras el asistente piensa, la respuesta queda guardada y la ve al volver', async () => {
    const user = userEvent.setup();
    let responder: (r: Response) => void = () => undefined;
    servidor(true, { 'POST /asistente/preguntar': () => new Promise<Response>((r) => { responder = r; }) });
    const { unmount } = renderizar('/asistente');
    await user.type(await screen.findByLabelText('Tu pregunta'), 'una pregunta lenta{Enter}');
    await screen.findByRole('status', { name: 'Consultando tus datos' });
    unmount(); // se fue a otra pantalla

    // Al volver, todavía está pensando; cuando llega la respuesta, aparece sola.
    servidor(true);
    renderizar('/asistente');
    expect(await screen.findByRole('status', { name: 'Consultando tus datos' })).toBeInTheDocument();
    expect(screen.getByText('una pregunta lenta')).toBeInTheDocument();
    responder(new Response(JSON.stringify(RESPUESTA), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await screen.findByText(/Hay 2 comercios con deuda vencida/)).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Consultando tus datos' })).not.toBeInTheDocument();
  });

  it('una respuesta que llega después de «Empezar una conversación nueva» no se mezcla con la conversación nueva', async () => {
    const user = userEvent.setup();
    let responder: (r: Response) => void = () => undefined;
    servidor(true, { 'POST /asistente/preguntar': () => new Promise<Response>((r) => { responder = r; }) });
    renderizar('/asistente');
    await user.type(await screen.findByLabelText('Tu pregunta'), 'una pregunta lenta{Enter}');
    expect(await screen.findByRole('status', { name: 'Consultando tus datos' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Empezar una conversación nueva' }));
    expect(screen.getByRole('region', { name: 'Ejemplos' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Consultando tus datos' })).not.toBeInTheDocument();
    // La respuesta vieja llega tarde: se descarta.
    responder(new Response(JSON.stringify(RESPUESTA), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.queryByText(/Hay 2 comercios con deuda vencida/)).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Ejemplos' })).toBeInTheDocument();
  });

  it('cuando el texto se acerca al máximo muestra cuántas letras lleva', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/asistente');
    const caja = await screen.findByLabelText('Tu pregunta');
    await user.click(caja);
    await user.paste('a'.repeat(399));
    expect(screen.queryByText(/\/500/)).not.toBeInTheDocument();
    await user.paste('bc');
    expect(screen.getByText('401/500')).toBeInTheDocument();
  });

  it('en el celular el teclado achica la pantalla mientras se está en el asistente (el cuadro queda arriba del teclado) y después se restaura', async () => {
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1.0';
    document.head.append(meta);
    try {
      servidor();
      const { unmount } = renderizar('/asistente');
      await screen.findByLabelText('Tu pregunta');
      expect(meta.content).toContain('interactive-widget=resizes-content');
      expect(meta.content).toContain('width=device-width');
      unmount();
      expect(meta.content).toBe('width=device-width, initial-scale=1.0');
    } finally {
      meta.remove();
    }
  });

  it('muestra el error del servidor y no sigue sin pregunta', async () => {
    const user = userEvent.setup();
    servidor(true, { 'POST /asistente/preguntar': () => errorApi(502, 'ASISTENTE_NO_DISPONIBLE', 'El asistente no pudo responder ahora. Probá de nuevo en un rato.') });
    renderizar('/asistente');
    const enviar = await screen.findByRole('button', { name: 'Enviar la pregunta' });
    expect(enviar).toBeDisabled();
    await user.type(screen.getByLabelText('Tu pregunta'), 'hola{Enter}');
    expect(await screen.findByText('El asistente no pudo responder ahora. Probá de nuevo en un rato.')).toBeInTheDocument();
  });

  it('está en el menú de quien puede ver los reportes (administrador y vendedor) y no en el del comercio', async () => {
    servidor();
    const { unmount } = renderizar('/');
    expect((await screen.findAllByRole('link', { name: /Asistente/ })).length).toBeGreaterThan(0);
    unmount();
    servidor(true, {}, PERFIL_VENDEDOR);
    const { unmount: otra } = renderizar('/');
    expect((await screen.findAllByRole('link', { name: /Asistente/ })).length).toBeGreaterThan(0);
    otra();
    instalarServidorFalso({ ...rutasConSesion(PERFIL_COMERCIO), 'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 3 }), 'GET /catalogo/campanas': () => json([]), 'GET /sugerencias/pedido': () => json({ pedidosAnalizados: 0, faltaHistoria: true, sugerencias: [] }), 'GET /sugerencias/capacidades': () => json({ pedidoPorTexto: false }) });
    renderizar('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /Asistente/ })).not.toBeInTheDocument();
  });
});
