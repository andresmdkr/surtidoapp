import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PedidoDeTexto } from '../src/api/catalogo';
import { CATEGORIAS, productoCatalogo } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_COMERCIO, rutasConSesion } from './servidor-falso';

const YERBA = productoCatalogo({ id: 1, nombre: 'Yerba mate Playadito 1 kg', precio: '1210.00' });
const COCA = productoCatalogo({ id: 3, nombre: 'Coca-Cola 2,25 L', precio: '4000.00' });
const COCA_ZERO = productoCatalogo({ id: 4, nombre: 'Coca-Cola Sin Azúcar 2,25 L', precio: '4000.00' });

const RESULTADO: PedidoDeTexto = {
  lineas: [{ producto: YERBA, cantidad: 2, texto: 'dos yerbas' }],
  dudas: [{ texto: 'coca', cantidad: 3, opciones: [COCA, COCA_ZERO] }],
  noEncontrado: ['repuesto de moto'],
};

function servidor(pedidoPorTexto = true, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_COMERCIO),
    'GET /categorias': () => json(CATEGORIAS),
    'GET /catalogo/secciones': () => json([{ categoriaId: 1, nombre: 'Almacén', total: 1, productos: [YERBA] }]),
    'GET /catalogo/campanas': () => json([]),
    'GET /catalogo/etiquetas': () => json([]),
    'GET /sugerencias/capacidades': () => json({ pedidoPorTexto }),
    ...extra,
  });
}

async function abrirYEscribir(user: ReturnType<typeof userEvent.setup>, texto = 'dos yerbas, 3 coca y un repuesto de moto'): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: /Pedí escribiendo o hablando/ }));
  const dialogo = await screen.findByRole('dialog', { name: 'Armá tu pedido con tus palabras' });
  await user.type(within(dialogo).getByLabelText(/Escribí o dictá lo que necesitás/), texto);
  return dialogo;
}

describe('pedido por texto', () => {
  it('si el servidor no lo tiene activado, no se ofrece', async () => {
    servidor(false);
    renderizar('/catalogo');
    await screen.findByRole('region', { name: 'Almacén' });
    expect(screen.queryByRole('button', { name: /Pedí escribiendo o hablando/ })).not.toBeInTheDocument();
  });

  it('traduce lo escrito: se revisan las cantidades, se elige entre las dudas y recién ahí se agrega al pedido', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor(true, { 'POST /sugerencias/texto': () => json(RESULTADO) });
    renderizar('/catalogo');
    const dialogo = await abrirYEscribir(user);
    await user.click(within(dialogo).getByRole('button', { name: 'Armar mi pedido' }));
    await waitFor(() => expect(llamadas.find((l) => l.ruta === '/sugerencias/texto')?.cuerpo).toEqual({ texto: 'dos yerbas, 3 coca y un repuesto de moto' }));

    // Lo que entendió, para revisar (todavía no se agregó nada).
    expect(await within(dialogo).findByText(/Todavía no se agregó nada a tu pedido/)).toBeInTheDocument();
    const entendidos = within(dialogo).getByRole('list', { name: 'Productos entendidos' });
    expect(within(entendidos).getByText('Yerba mate Playadito 1 kg')).toBeInTheDocument();
    expect(within(entendidos).getByText('Escribiste: «dos yerbas»')).toBeInTheDocument();
    expect(within(dialogo).getByText(/No encontré en el catálogo: «repuesto de moto»/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mi pedido/ })).not.toBeInTheDocument();

    // La duda tiene que resolverse antes de agregar.
    const agregar = within(dialogo).getByRole('button', { name: 'Elegí una opción' });
    expect(agregar).toBeDisabled();
    await user.click(within(within(dialogo).getByRole('group', { name: 'Opciones para «coca»' })).getByRole('button', { name: 'Coca-Cola Sin Azúcar 2,25 L' }));
    // Y se pueden ajustar las cantidades.
    await user.click(within(entendidos).getByRole('button', { name: 'Sumar uno a Yerba mate Playadito 1 kg' }));
    const confirmar = within(dialogo).getByRole('button', { name: /^Agregar al pedido \(2\)/ });
    expect(confirmar).toHaveTextContent('$15.630'); // 3 yerbas × 1.210 + 3 coca zero × 4.000
    await user.click(confirmar);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Mi pedido (2)' })).toBeInTheDocument();
    // (el contador aparece en la tarjeta del catálogo y en el panel del pedido)
    for (const campo of screen.getAllByRole('textbox', { name: 'Cantidad de Coca-Cola Sin Azúcar 2,25 L' })) expect(campo).toHaveValue('3');
    for (const campo of screen.getAllByRole('textbox', { name: 'Cantidad de Yerba mate Playadito 1 kg' })) expect(campo).toHaveValue('3');
  });

  it('una línea se puede sacar con el tacho y una duda se puede descartar con «Ninguno»', async () => {
    const user = userEvent.setup();
    servidor(true, { 'POST /sugerencias/texto': () => json({ lineas: [{ producto: YERBA, cantidad: 1, texto: 'una yerba' }], dudas: [{ texto: 'coca', cantidad: 1, opciones: [COCA, COCA_ZERO] }], noEncontrado: [] }) });
    renderizar('/catalogo');
    const dialogo = await abrirYEscribir(user, 'una yerba y coca');
    await user.click(within(dialogo).getByRole('button', { name: 'Armar mi pedido' }));
    await user.click(await within(dialogo).findByRole('button', { name: 'Ninguno' }));
    expect(within(dialogo).queryByRole('group', { name: /Opciones para/ })).not.toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Quitar Yerba mate Playadito 1 kg del pedido' }));
    expect(within(dialogo).getByRole('button', { name: /^Agregar al pedido \(0\)/ })).toBeDisabled();
  });

  it('si no se pudo armar nada o el asistente falla, lo explica', async () => {
    const user = userEvent.setup();
    let falla = true;
    servidor(true, { 'POST /sugerencias/texto': () => (falla ? errorApi(502, 'ASISTENTE_NO_DISPONIBLE', 'El asistente no pudo armar el pedido ahora. Probá de nuevo en un rato o usá el catálogo.') : json({ lineas: [], dudas: [], noEncontrado: ['xyz'] })) });
    renderizar('/catalogo');
    const dialogo = await abrirYEscribir(user, 'xyz');
    await user.click(within(dialogo).getByRole('button', { name: 'Armar mi pedido' }));
    expect(await within(dialogo).findByText(/El asistente no pudo armar el pedido ahora/)).toBeInTheDocument();
    falla = false;
    await user.click(within(dialogo).getByRole('button', { name: 'Armar mi pedido' }));
    expect(await within(dialogo).findByText(/No pude armar ningún producto/)).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: '← Escribir de nuevo' }));
    expect(within(dialogo).getByLabelText(/Escribí o dictá lo que necesitás/)).toHaveValue('xyz');
  });

  it('con un navegador que reconoce la voz, el micrófono agrega lo dictado al texto', async () => {
    const user = userEvent.setup();
    class ReconocimientoFalso {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: ((e: { resultIndex: number; results: (({ transcript: string })[] & { isFinal: boolean })[] }) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start(): void {
        this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'tres alfajores' }], { isFinal: true })] });
      }
      stop(): void {}
    }
    vi.stubGlobal('webkitSpeechRecognition', ReconocimientoFalso);
    servidor();
    renderizar('/catalogo');
    const dialogo = await abrirYEscribir(user, 'dos yerbas');
    await user.click(within(dialogo).getByRole('button', { name: 'Dictar el pedido con la voz' }));
    expect(within(dialogo).getByLabelText(/Escribí o dictá lo que necesitás/)).toHaveValue('dos yerbas, tres alfajores');
  });
});
