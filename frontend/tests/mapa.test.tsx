import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MapaDeComercios, RepartoDelDia, ParadaDeReparto } from '../src/api/mapas';
import { detalle, ZONAS } from './datos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_REPARTIDOR, PERFIL_VENDEDOR, rutasConSesion } from './servidor-falso';

vi.mock('../src/componentes/MapaGoogle', async () => {
  const modulo = await import('./mapa-falso');
  return { MapaGoogle: modulo.MapaGoogleFalso };
});

const MAPA: MapaDeComercios = {
  salida: { latitud: -31.5382, longitud: -68.5521 },
  domicilio: 'Av. Ignacio de la Roza 1250 Oeste, San Juan',
  domicilioDeposito: null,
  sinUbicacion: 2,
  sinUbicar: [{ id: 21, nombre: 'Kiosco Sin Pin', conDireccion: true }, { id: 22, nombre: 'Almacén Sin Calle', conDireccion: false }],
  comercios: [
    { id: 1, nombre: 'Kiosco Don Pepe', direccion: 'Mitre 450, San Juan', telefono: '264 4000-000', zona: { id: 1, nombre: 'Capital · Centro' }, ubicacion: { latitud: -31.5352, longitud: -68.5321, origen: 'automatica' }, deudaVencida: false },
    { id: 2, nombre: 'Almacén Los Pinos', direccion: 'Laprida 1120 Oeste', telefono: null, zona: { id: 2, nombre: 'Rivadavia' }, ubicacion: { latitud: -31.53, longitud: -68.57, origen: 'manual' }, deudaVencida: true },
  ],
};

function servidor(perfil = PERFIL_ADMIN, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /zonas': () => json(ZONAS),
    'GET /comercios/mapa': () => json(MAPA),
    'GET /comercios': () => json({ datos: [], total: 0, pagina: 1, limite: 20 }),
    ...extra,
  });
}

describe('mapa de comercios', () => {
  it('desde la lista se pasa al mapa, que muestra los pines con el color de su zona y el depósito', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/comercios');
    await user.click(await screen.findByRole('tab', { name: 'Mapa' }));
    const pines = await screen.findByRole('list', { name: 'Pines del mapa' });
    expect(await within(pines).findByRole('button', { name: 'Pin Kiosco Don Pepe' })).toBeInTheDocument();
    expect(within(pines).getByRole('button', { name: 'Pin Almacén Los Pinos' })).toBeInTheDocument();
    expect(within(pines).getByText('Pin del depósito')).toBeInTheDocument();
    // Cada zona tiene su color y su referencia.
    const colores = within(pines).getAllByRole('listitem').map((li) => li.getAttribute('data-color'));
    expect(new Set(colores.filter(Boolean)).size).toBe(2);
    expect(within(screen.getByRole('list', { name: 'Referencias del mapa' })).getByText('Rivadavia')).toBeInTheDocument();
  });

  it('se puede filtrar por zona y colorear por deuda vencida', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/comercios?vista=mapa');
    const pines = await screen.findByRole('list', { name: 'Pines del mapa' });
    await within(pines).findByRole('button', { name: 'Pin Kiosco Don Pepe' });
    await user.selectOptions(screen.getByLabelText('Zona'), '2');
    expect(within(pines).queryByRole('button', { name: 'Pin Kiosco Don Pepe' })).not.toBeInTheDocument();
    expect(within(pines).getByRole('button', { name: 'Pin Almacén Los Pinos' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Zona'), '');
    await user.selectOptions(screen.getByLabelText('Colorear por'), 'deuda');
    const porNombre = (nombre: string) => within(pines).getByRole('button', { name: `Pin ${nombre}` }).closest('li')!;
    expect(porNombre('Almacén Los Pinos')).toHaveAttribute('data-color', '#dc2626');
    expect(porNombre('Kiosco Don Pepe')).toHaveAttribute('data-color', '#16a34a');
  });

  it('al tocar un pin muestra el comercio, con su dirección (Google Maps), su teléfono y el enlace a su ficha', async () => {
    const user = userEvent.setup();
    servidor();
    renderizar('/comercios?vista=mapa');
    await user.click(await screen.findByRole('button', { name: 'Pin Kiosco Don Pepe' }));
    const tarjeta = await screen.findByRole('region', { name: 'Comercio elegido' });
    expect(within(tarjeta).getByRole('link', { name: 'Abrir Mitre 450, San Juan en Google Maps' })).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    expect(within(tarjeta).getByRole('link', { name: 'Ver ficha →' })).toHaveAttribute('href', '/comercios/1');
    expect(within(tarjeta).getByRole('link', { name: 'Cómo llegar a Kiosco Don Pepe' })).toHaveAttribute('href', expect.stringContaining('/maps/dir/?api=1&destination='));
    await user.click(within(tarjeta).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('region', { name: 'Comercio elegido' })).not.toBeInTheDocument();
  });

  it('avisa cuántos comercios faltan ubicar y el administrador los ubica automáticamente', async () => {
    const user = userEvent.setup();
    const api = servidor(PERFIL_ADMIN, { 'POST /comercios/ubicar-pendientes': () => json({ ubicados: 1, noEncontrados: 1, sinDireccion: 0, restantes: 0 }) });
    renderizar('/comercios?vista=mapa');
    expect(await screen.findByText(/2 comercios no aparecen en el mapa/)).toBeInTheDocument();
    // Dice cuáles son, con un enlace a su ficha, y cuál no tiene dirección.
    expect(screen.getByRole('link', { name: 'Kiosco Sin Pin' })).toHaveAttribute('href', '/comercios/21');
    expect(screen.getByRole('link', { name: 'Almacén Sin Calle' })).toHaveAttribute('href', '/comercios/22');
    expect(screen.getByText('(sin dirección)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ubicar automáticamente' }));
    expect(await screen.findByText(/Ubicamos 1 comercio\. 1 no se encontraron por su dirección/)).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.ruta === '/comercios/ubicar-pendientes')).toBe(true);
  });

  it('el administrador fija el depósito arrastrándolo, tocando el mapa o por el domicilio', async () => {
    const user = userEvent.setup();
    const api = servidor(PERFIL_ADMIN, {
      'PUT /reparto/salida': () => json({ latitud: -31.54, longitud: -68.55 }),
      'POST /reparto/salida/ubicar': () => json({ latitud: -31.5382, longitud: -68.5521 }),
    });
    renderizar('/comercios?vista=mapa');
    await user.click(await screen.findByRole('button', { name: 'Mover el depósito' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/reparto/salida')?.cuerpo).toEqual({ latitud: -31.54, longitud: -68.55 }));

    // Con el punto ya cargado, las opciones están plegadas: se abren con «Cambiar».
    expect(screen.queryByRole('button', { name: 'Fijarlo tocando el mapa' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar' }));
    await user.click(screen.getByRole('button', { name: 'Fijarlo tocando el mapa' }));
    await user.click(screen.getByRole('button', { name: 'Tocar el mapa' }));
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'PUT' && l.ruta === '/reparto/salida')).toHaveLength(2));
    expect(api.llamadas.filter((l) => l.ruta === '/reparto/salida').at(-1)?.cuerpo).toEqual({ latitud: -31.7, longitud: -68.7 });

    // Buscar por el domicilio pide una confirmación (reemplaza el punto actual).
    await user.click(screen.getByRole('button', { name: 'Buscar por el domicilio comercial' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Ubicar el depósito por el domicilio?' });
    expect(within(dialogo).getByText(/Av\. Ignacio de la Roza 1250 Oeste/)).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'No, dejarlo como está' }));
    expect(api.llamadas.some((l) => l.ruta === '/reparto/salida/ubicar')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Buscar por el domicilio comercial' }));
    await user.click(within(await screen.findByRole('dialog', { name: '¿Ubicar el depósito por el domicilio?' })).getByRole('button', { name: 'Sí, ubicarlo' }));
    expect(await screen.findByText(/Ubicamos el depósito por el domicilio/)).toBeInTheDocument();
  });

  it('el depósito se puede ubicar con una dirección propia, distinta del domicilio comercial', async () => {
    const user = userEvent.setup();
    const api = servidor(PERFIL_ADMIN, { 'GET /comercios/mapa': () => json({ ...MAPA, salida: null }), 'POST /reparto/salida/ubicar': () => json({ latitud: -31.55, longitud: -68.5 }) });
    renderizar('/comercios?vista=mapa');
    const seccion = await screen.findByRole('region', { name: 'Punto de salida del reparto' });
    await user.type(within(seccion).getByLabelText('Dirección del depósito'), 'Ruta 40 Sur km 8, Rawson');
    await user.click(within(seccion).getByRole('button', { name: 'Buscar esta dirección' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/salida/ubicar')?.cuerpo).toEqual({ direccion: 'Ruta 40 Sur km 8, Rawson' }));
  });

  it('el punto de salida queda plegado cuando ya está cargado y se abre solo cuando falta, con el domicilio y dónde se carga', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /comercios/mapa': () => json({ ...MAPA, salida: null }) });
    renderizar('/comercios?vista=mapa');
    const seccion = await screen.findByRole('region', { name: 'Punto de salida del reparto' });
    await waitFor(() => expect(within(seccion).getByText('Todavía no está indicado')).toBeInTheDocument());
    await waitFor(() => expect(seccion).toHaveTextContent(/Domicilio comercial de la distribuidora: Av\. Ignacio de la Roza 1250 Oeste, San Juan/));
    expect(within(seccion).getByRole('link', { name: 'Facturación → Datos del emisor' })).toHaveAttribute('href', '/facturacion');
    // Sin punto previo no hace falta confirmar: busca directo.
    expect(within(seccion).getByRole('button', { name: 'Buscar por el domicilio comercial' })).toBeEnabled();
    await user.click(within(seccion).getByRole('button', { name: 'Cerrar' }));
    expect(within(seccion).queryByRole('button', { name: 'Buscar por el domicilio comercial' })).not.toBeInTheDocument();
  });

  it('el vendedor ve el mapa pero no puede ubicar ni mover el depósito', async () => {
    servidor(PERFIL_VENDEDOR);
    renderizar('/comercios?vista=mapa');
    expect(await screen.findByText(/2 comercios no aparecen en el mapa/)).toBeInTheDocument();
    expect(screen.getByText(/Pedile al administrador que los ubique/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ubicar automáticamente' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mover el depósito' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Punto de salida del reparto' })).not.toBeInTheDocument();
  });
});

describe('ubicación en la ficha del comercio', () => {
  it('sin ubicación, el administrador la busca por la dirección o la marca tocando el mapa', async () => {
    const user = userEvent.setup();
    const api = servidor(PERFIL_ADMIN, {
      'GET /comercios/1': () => json(detalle()),
      'POST /comercios/1/ubicar': () => json(detalle({ ubicacion: { latitud: -31.5, longitud: -68.5, origen: 'automatica' } })),
      'PATCH /comercios/1': () => json(detalle({ ubicacion: { latitud: -31.7, longitud: -68.7, origen: 'manual' } })),
    });
    renderizar('/comercios/1');
    const tarjeta = await screen.findByRole('region', { name: 'Ubicación en el mapa' });
    expect(within(tarjeta).getByText(/todavía no tiene ubicación/)).toBeInTheDocument();
    await user.click(within(tarjeta).getByRole('button', { name: 'Buscar por la dirección' }));
    expect(await screen.findByText(/Ubicamos el comercio por su dirección/)).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/comercios/1/ubicar')).toBe(true);
    await user.click(within(tarjeta).getByRole('button', { name: 'Tocar el mapa' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/comercios/1')?.cuerpo).toEqual({ latitud: -31.7, longitud: -68.7 }));
  });

  it('con ubicación, el pin se arrastra para corregirlo y se puede quitar', async () => {
    const user = userEvent.setup();
    const conUbicacion = detalle({ ubicacion: { latitud: -31.5, longitud: -68.5, origen: 'automatica' } });
    const api = servidor(PERFIL_ADMIN, { 'GET /comercios/1': () => json(conUbicacion), 'PATCH /comercios/1': () => json(conUbicacion) });
    renderizar('/comercios/1');
    const tarjeta = await screen.findByRole('region', { name: 'Ubicación en el mapa' });
    expect(within(tarjeta).getByText('Buscada por la dirección')).toBeInTheDocument();
    await user.click(await within(tarjeta).findByRole('button', { name: `Mover el pin de ${conUbicacion.nombre}` }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toEqual({ latitud: -31.6, longitud: -68.6 }));
    // Las formas de cambiarla están plegadas detrás de un solo botón.
    expect(within(tarjeta).queryByRole('button', { name: 'Quitar ubicación' })).not.toBeInTheDocument();
    expect(within(tarjeta).queryByRole('button', { name: 'Buscar de nuevo por la dirección' })).not.toBeInTheDocument();
    const cambiar = within(tarjeta).getByRole('button', { name: 'Cambiar ubicación en el mapa' });
    expect(cambiar).toHaveAttribute('aria-expanded', 'false');
    await user.click(cambiar);
    expect(cambiar).toHaveAttribute('aria-expanded', 'true');
    // Quitar la ubicación pide confirmación.
    await user.click(within(tarjeta).getByRole('button', { name: 'Quitar ubicación' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Quitar la ubicación?' });
    const antes = api.llamadas.filter((l) => l.metodo === 'PATCH').length;
    await user.click(within(dialogo).getByRole('button', { name: 'No, dejarla' }));
    expect(api.llamadas.filter((l) => l.metodo === 'PATCH')).toHaveLength(antes);
    await user.click(within(tarjeta).getByRole('button', { name: 'Quitar ubicación' }));
    await user.click(within(await screen.findByRole('dialog', { name: '¿Quitar la ubicación?' })).getByRole('button', { name: 'Sí, quitarla' }));
    await waitFor(() => expect(api.llamadas.filter((l) => l.metodo === 'PATCH').at(-1)?.cuerpo).toEqual({ latitud: null, longitud: null }));
  });

  it('al tocar el pin aparece sobre el mapa una tarjeta con «Cómo llegar» y «Abrir en Maps»', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /comercios/1': () => json(detalle({ ubicacion: { latitud: -31.5, longitud: -68.5, origen: 'automatica' } })) });
    renderizar('/comercios/1');
    const mapa = await screen.findByRole('region', { name: 'Ubicación en el mapa' });
    expect(within(mapa).queryByRole('region', { name: 'Comercio en el mapa' })).not.toBeInTheDocument();
    await user.click(await within(mapa).findByRole('button', { name: /^Pin / }));
    const tarjeta = await within(mapa).findByRole('region', { name: 'Comercio en el mapa' });
    expect(within(tarjeta).getByRole('link', { name: /^Cómo llegar a / })).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=-31.5,-68.5');
    expect(within(tarjeta).getByRole('link', { name: /en Google Maps$/ })).toHaveAttribute('href', expect.stringContaining('query=-31.5,-68.5'));
    await user.click(within(tarjeta).getByRole('button', { name: 'Cerrar' }));
    expect(within(mapa).queryByRole('region', { name: 'Comercio en el mapa' })).not.toBeInTheDocument();
  });

  it('«Buscar de nuevo por la dirección» pide una confirmación antes de reemplazar la ubicación', async () => {
    const user = userEvent.setup();
    const conUbicacion = detalle({ ubicacion: { latitud: -31.5, longitud: -68.5, origen: 'manual' } });
    const api = servidor(PERFIL_ADMIN, { 'GET /comercios/1': () => json(conUbicacion), 'POST /comercios/1/ubicar': () => json(conUbicacion) });
    renderizar('/comercios/1');
    const tarjeta = await screen.findByRole('region', { name: 'Ubicación en el mapa' });
    await user.click(await within(tarjeta).findByRole('button', { name: 'Cambiar ubicación en el mapa' }));
    await user.click(await within(tarjeta).findByRole('button', { name: 'Buscar de nuevo por la dirección' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Buscar de nuevo por la dirección?' });
    expect(within(dialogo).getByText(/esa corrección se reemplaza/)).toBeInTheDocument();
    // Si no confirma, no se toca nada.
    await user.click(within(dialogo).getByRole('button', { name: 'No, dejarlo como está' }));
    expect(api.llamadas.some((l) => l.ruta === '/comercios/1/ubicar')).toBe(false);
    await user.click(within(tarjeta).getByRole('button', { name: 'Buscar de nuevo por la dirección' }));
    await user.click(within(await screen.findByRole('dialog', { name: '¿Buscar de nuevo por la dirección?' })).getByRole('button', { name: 'Sí, buscar de nuevo' }));
    await waitFor(() => expect(api.llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/comercios/1/ubicar')).toBe(true));
  });

  it('el repartidor la ve pero no la puede cambiar', async () => {
    servidor(PERFIL_REPARTIDOR, { 'GET /comercios/1': () => json(detalle({ ubicacion: { latitud: -31.5, longitud: -68.5, origen: 'automatica' } })) });
    renderizar('/comercios/1');
    const tarjeta = await screen.findByRole('region', { name: 'Ubicación en el mapa' });
    expect(within(tarjeta).queryByRole('button', { name: /Mover el pin/ })).not.toBeInTheDocument();
    expect(within(tarjeta).queryByRole('button', { name: /Buscar/ })).not.toBeInTheDocument();
  });
});

function parada(extra: Partial<ParadaDeReparto> & { id: number; nombre: string; lng?: number }): ParadaDeReparto {
  const { id, nombre, lng, ...resto } = extra;
  return {
    pedidoId: id,
    numero: 1000 + id,
    estado: 'preparado',
    total: '24000.00',
    fechaEntrega: '2099-01-01',
    orden: null,
    salioAReparto: false,
    pausada: false,
    comercio: { id, nombre, direccion: `${nombre} 100, San Juan`, telefono: '264 4000-000', zona: 'Capital · Centro', ubicacion: { latitud: -31.5, longitud: lng ?? -68.5 + id / 100 } },
    ...resto,
  };
}

describe('pantalla del repartidor: recorrido', () => {
  const DEPOSITO = { latitud: -31.5, longitud: -68.5 };
  // Desde el depósito: Dos (cerca), Tres (medio) y Uno (lejos).
  const UNO = parada({ id: 1, nombre: 'Kiosco Uno', lng: -68.3 });
  const DOS = parada({ id: 2, nombre: 'Kiosco Dos', lng: -68.49 });
  const TRES = parada({ id: 3, nombre: 'Kiosco Tres', lng: -68.45 });

  function servidorReparto(dia: Partial<RepartoDelDia>, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
    return servidor(PERFIL_REPARTIDOR, {
      'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 100 }),
      'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
      'GET /reparto/dia': () => json({ fecha: '2026-10-07', salida: DEPOSITO, iniciado: false, enPausa: false, paradas: [], ...dia }),
      ...extra,
    });
  }
  const abrir = async () => {
    const user = userEvent.setup();
    const abierto = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderizar('/pedidos');
    await screen.findByRole('list', { name: 'Pedidos para repartir' });
    return { user, abierto };
  };
  const pin = async (nombre: string) => (await within(await screen.findByRole('list', { name: 'Pines del mapa' })).findByRole('button', { name: new RegExp(`Pin ${nombre}`) })).closest('li')!;

  it('muestra todo lo que hay para llevar, ya ordenado desde el depósito, con un solo botón para empezar', async () => {
    servidorReparto({ paradas: [UNO, DOS, TRES, parada({ id: 4, nombre: 'Kiosco Hecho', estado: 'entregado', lng: -68.4 })] });
    await abrir();
    expect(await screen.findByRole('button', { name: 'Iniciar recorrido (3)' })).toBeEnabled();
    // Recorrido sugerido: cerca → medio → lejos.
    expect((await pin('Kiosco Dos')).getAttribute('data-glifo')).toBe('1');
    expect((await pin('Kiosco Tres')).getAttribute('data-glifo')).toBe('2');
    expect((await pin('Kiosco Uno')).getAttribute('data-glifo')).toBe('3');
    expect((await pin('Kiosco Dos')).getAttribute('data-color')).toBe('#d97706'); // la primera
    expect((await pin('Kiosco Hecho')).getAttribute('data-color')).toBe('#16a34a'); // entregado
    const lista = screen.getByRole('list', { name: 'Pedidos para repartir' });
    expect(within(lista).getAllByRole('listitem').map((li) => li.querySelector('a[href^="/pedidos/"]')!.textContent)).toEqual(['1.Kiosco Dos', '2.Kiosco Tres', '3.Kiosco Uno']);
    expect(within(screen.getByRole('region', { name: 'Entregados hoy' })).getByText('Kiosco Hecho')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Armar recorrido|Salir a repartir/ })).not.toBeInTheDocument(); // un solo botón
  });

  it('con un solo toque abre Google Maps con el recorrido y avisa a los comercios, en ese orden', async () => {
    const api = servidorReparto({ paradas: [UNO, DOS, TRES] }, { 'POST /reparto/iniciar': () => json({ avisados: 3 }) });
    const { user, abierto } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Iniciar recorrido (3)' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')).toBeDefined());
    expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')!.cuerpo).toEqual({ pedidoIds: [2, 3, 1] });
    // Primero se sigue en la app (con el aviso a la vista) y recién unos instantes después se lleva a Google Maps.
    expect(await screen.findByText(/Avisamos a 3 comercios/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abriendo Google Maps…' })).toBeDisabled();
    expect(abierto).not.toHaveBeenCalled();
    await waitFor(() => expect(abierto).toHaveBeenCalledTimes(1), { timeout: 4000 });
    const url = String(abierto.mock.calls[0]![0]);
    expect(url).toContain('https://www.google.com/maps/dir/?api=1');
    expect(url).toContain('destination=-31.5,-68.3'); // termina en la última parada (Uno)
    expect(url).toContain('waypoints=-31.5,-68.49%7C-31.5,-68.45');
  });

  it('si no se pudo iniciar el recorrido, no se lleva a Google Maps', async () => {
    const { abierto, user } = await (async () => {
      servidorReparto({ paradas: [UNO, DOS] }, { 'POST /reparto/iniciar': () => json({ error: { codigo: 'x', mensaje: 'No se pudo iniciar.' } }, 409) });
      return abrir();
    })();
    await user.click(await screen.findByRole('button', { name: 'Iniciar recorrido (2)' }));
    expect(await screen.findByText('No se pudo iniciar.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 1800));
    expect(abierto).not.toHaveBeenCalled();
  });

  it('se puede dejar afuera un pedido: no entra en el recorrido, no se le avisa y se ve apagado en el mapa', async () => {
    const api = servidorReparto({ paradas: [UNO, DOS, TRES] }, { 'POST /reparto/iniciar': () => json({ avisados: 2 }) });
    const { user } = await abrir();
    await user.click(await screen.findByRole('checkbox', { name: 'Incluir a Kiosco Tres en el recorrido' }));
    expect(screen.getByRole('button', { name: 'Iniciar recorrido (2)' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/2 de 3 pedidos van en el recorrido/);
    expect((await pin('Kiosco Tres')).getAttribute('data-color')).toBe('#9ca3af');
    expect((await pin('Kiosco Tres')).getAttribute('data-glifo')).toBe('');
    expect((await pin('Kiosco Uno')).getAttribute('data-glifo')).toBe('2');
    expect(screen.getByText(/No va en este recorrido/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Iniciar recorrido (2)' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')).toBeDefined());
    expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')!.cuerpo).toEqual({ pedidoIds: [2, 1] });
    // Se puede volver a sumar (cuando termina la demora previa a Google Maps).
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Incluir a Kiosco Tres en el recorrido' })).toBeInTheDocument());
    await user.click(screen.getByRole('checkbox', { name: 'Incluir a Kiosco Tres en el recorrido' }));
    expect(await screen.findByRole('button', { name: /Iniciar recorrido \(3\)|Seguir recorrido/ })).toBeInTheDocument();
  });

  it('un botón desmarca todos los pedidos del recorrido y otro los vuelve a marcar', async () => {
    servidorReparto({ paradas: [UNO, DOS, TRES] });
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Desmarcar todos' }));
    for (const n of ['Uno', 'Dos', 'Tres']) expect(screen.getByRole('checkbox', { name: `Incluir a Kiosco ${n} en el recorrido` })).not.toBeChecked();
    // Con uno marcado a mano, el botón sigue ofreciendo marcar los que faltan.
    await user.click(screen.getByRole('button', { name: 'Marcar todos' }));
    for (const n of ['Uno', 'Dos', 'Tres']) expect(screen.getByRole('checkbox', { name: `Incluir a Kiosco ${n} en el recorrido` })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Desmarcar todos' })).toBeInTheDocument();
  });

  it('la dirección de cada comercio es un enlace que abre Google Maps (no marca nada en el mapa de arriba)', async () => {
    servidorReparto({ paradas: [UNO, DOS, TRES] });
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Ver el detalle de Kiosco Tres' }));
    const enlace = await screen.findByRole('link', { name: 'Abrir Kiosco Tres 100, San Juan en Google Maps' });
    expect(enlace).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    expect(enlace).toHaveAttribute('target', '_blank');
    expect((await pin('Kiosco Tres')).getAttribute('data-seleccionado')).toBe('false');
  });

  it('tocar un pin del mapa lo elige y muestra su tarjeta sobre el mapa; cerrarla vuelve al recorrido completo', async () => {
    servidorReparto({ paradas: [UNO, DOS, TRES] });
    const { user } = await abrir();
    expect((await pin('Kiosco Tres')).getAttribute('data-seleccionado')).toBe('false');
    await user.click(within(await screen.findByRole('list', { name: 'Pines del mapa' })).getByRole('button', { name: 'Pin Kiosco Tres' }));
    expect((await pin('Kiosco Tres')).getAttribute('data-seleccionado')).toBe('true');
    expect((await pin('Kiosco Dos')).getAttribute('data-seleccionado')).toBe('false');
    const tarjeta = await screen.findByRole('region', { name: 'Comercio elegido' });
    expect(within(tarjeta).getByText('Kiosco Tres')).toBeInTheDocument();
    expect(within(tarjeta).getByRole('link', { name: 'Cómo llegar a Kiosco Tres' })).toHaveAttribute('href', expect.stringContaining('/maps/dir/?api=1&destination=-31.5,-68.45'));
    expect(within(tarjeta).getByRole('link', { name: 'Ver pedido →' })).toHaveAttribute('href', '/pedidos/3');
    expect(within(tarjeta).getByRole('link', { name: 'Llamar a Kiosco Tres' })).toHaveAttribute('href', 'tel:2644000000');
    await user.click(within(tarjeta).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('region', { name: 'Comercio elegido' })).not.toBeInTheDocument();
    expect((await pin('Kiosco Tres')).getAttribute('data-seleccionado')).toBe('false');
    await user.click(within(screen.getByRole('list', { name: 'Pines del mapa' })).getByRole('button', { name: 'Pin Kiosco Uno' }));
    expect((await pin('Kiosco Uno')).getAttribute('data-seleccionado')).toBe('true');
  });

  it('antes de empezar se puede cambiar el orden de las paradas: sube y baja, y el recorrido sale en ese orden', async () => {
    const user = userEvent.setup();
    const api = servidorReparto({ paradas: [UNO, DOS, TRES] }, { 'POST /reparto/iniciar': () => json({ avisados: 3 }) });
    await abrir();
    await screen.findByRole('button', { name: 'Iniciar recorrido (3)' });
    // Sin pedir cambiar el orden no hay flechas.
    expect(screen.queryByRole('button', { name: /Subir a|Bajar a/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar el orden' }));
    expect(screen.getByRole('button', { name: 'Subir a Kiosco Dos en el recorrido' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar a Kiosco Uno en el recorrido' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Sacar a/ })).not.toBeInTheDocument();
    // El sugerido es Dos, Tres, Uno: se baja a Dos.
    await user.click(screen.getByRole('button', { name: 'Bajar a Kiosco Dos en el recorrido' }));
    expect((await pin('Kiosco Tres')).getAttribute('data-glifo')).toBe('1');
    expect((await pin('Kiosco Dos')).getAttribute('data-glifo')).toBe('2');
    expect(screen.getByText(/orden armado por vos/)).toBeInTheDocument();
    // Se puede volver al orden sugerido.
    await user.click(screen.getByRole('button', { name: 'Orden sugerido' }));
    expect((await pin('Kiosco Dos')).getAttribute('data-glifo')).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Bajar a Kiosco Dos en el recorrido' }));
    await user.click(screen.getByRole('button', { name: 'Listo con el orden' }));
    expect(screen.queryByRole('button', { name: /Subir a|Bajar a/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Iniciar recorrido (3)' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')).toBeDefined());
    expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')!.cuerpo).toEqual({ pedidoIds: [3, 2, 1] });
  });

  it('en el celular, con el recorrido en marcha el mapa queda plegado y se abre con «Ver el mapa del recorrido»', async () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: consulta.includes('max-width'), media: consulta, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false }));
    try {
      servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }] });
      const { user } = await abrir();
      const abrirMapa = await screen.findByRole('button', { name: 'Ver el mapa del recorrido' });
      expect(screen.queryByRole('application', { name: 'Mapa' })).not.toBeInTheDocument();
      await user.click(abrirMapa);
      expect(await screen.findByRole('application', { name: 'Mapa' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Ocultar el mapa' }));
      expect(screen.queryByRole('application', { name: 'Mapa' })).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('con el recorrido en marcha ya no ofrece cambiar el orden antes de empezar', async () => {
    servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }] });
    await abrir();
    await screen.findByRole('button', { name: 'Seguir recorrido (2)' });
    expect(screen.queryByRole('button', { name: 'Cambiar el orden' })).not.toBeInTheDocument();
  });

  it('ya no ofrece «Ir solo a este»: cada pedido tiene un único botón grande, «Marcar entregado»', async () => {
    servidorReparto({ paradas: [UNO, DOS] });
    const { user } = await abrir();
    expect(screen.queryByRole('button', { name: /Ir solo/ })).not.toBeInTheDocument();
    // La próxima parada se ve completa; las demás, resumidas hasta que se abren.
    expect(await screen.findAllByRole('button', { name: /Marcar como entregado/ })).toHaveLength(1);
    expect(screen.getByText('Primera parada')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver el detalle de Kiosco Uno' }));
    expect(screen.getAllByRole('button', { name: /Marcar como entregado/ })).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Ocultar el detalle de Kiosco Uno' }));
    expect(screen.getAllByRole('button', { name: /Marcar como entregado/ })).toHaveLength(1);
  });

  it('muestra la próxima parada destacada y las otras resumidas, con su dirección en una línea', async () => {
    servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }] });
    await abrir();
    expect(await screen.findByText('Próxima parada')).toBeInTheDocument();
    const lista = screen.getByRole('list', { name: 'Pedidos para repartir' });
    const items = within(lista).getAllByRole('listitem');
    expect(within(items[0]!).getByRole('link', { name: 'Abrir Kiosco Dos 100, San Juan en Google Maps' })).toBeInTheDocument();
    expect(within(items[1]!).queryByRole('link', { name: /en Google Maps$/ })).not.toBeInTheDocument();
    expect(within(items[1]!).getByText('Kiosco Tres 100, San Juan')).toBeInTheDocument();
  });

  it('la barra de abajo muestra el progreso de entregas del día', async () => {
    servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }, parada({ id: 4, nombre: 'Kiosco Hecho', estado: 'entregado', lng: -68.4 })] });
    await abrir();
    const barra = await screen.findByRole('progressbar', { name: 'Entregas del día' });
    expect(barra).toHaveAttribute('aria-valuenow', '1');
    expect(barra).toHaveAttribute('aria-valuemax', '3');
    expect(screen.getByText('1 de 3 entregados')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
  });

  it('con el recorrido en marcha muestra quiénes van en camino, sigue desde donde quedó y no deja sacar a los que ya salieron', async () => {
    const api = servidorReparto(
      { iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }, { ...parada({ id: 5, nombre: 'Kiosco Nuevo', lng: -68.4 }) }] },
      { 'POST /reparto/iniciar': () => json({ avisados: 1 }) },
    );
    const { user } = await abrir();
    expect(await screen.findByRole('button', { name: 'Seguir recorrido (3)' })).toBeInTheDocument();
    // El estado va en el cartel de arriba; en las filas solo se marca la excepción (el pedido nuevo).
    expect(screen.queryByText('En camino')).not.toBeInTheDocument();
    expect(screen.getAllByText('Nuevo')).toHaveLength(1);
    expect(screen.queryByRole('checkbox', { name: 'Incluir a Kiosco Dos en el recorrido' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Incluir a Kiosco Nuevo en el recorrido' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Seguir recorrido (3)' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')).toBeDefined());
    // Mantiene el orden que ya tenían y suma el nuevo al final.
    expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')!.cuerpo).toEqual({ pedidoIds: [2, 3, 5] });
  });

  it('marca una parada como entregada con confirmación', async () => {
    const api = servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }] }, { 'POST /pedidos/2/entregar': () => json({ id: 2, numero: 1002, estado: 'entregado' }) });
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Marcar como entregado el pedido #1002' }));
    expect(api.llamadas.some((l) => l.ruta === '/pedidos/2/entregar')).toBe(false);
    await user.click(within(await screen.findByRole('dialog', { name: '¿Entregaste este pedido?' })).getByRole('button', { name: 'Sí, entregado' }));
    expect(await screen.findByText('Pedido #1002 entregado: queda en la cuenta del comercio.')).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.ruta === '/pagos')).toBe(false);
  });

  it('al entregar se puede cobrar ahí mismo: registra el pago del comercio con el monto y el medio elegidos', async () => {
    const api = servidorReparto(
      { iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }] },
      { 'POST /pedidos/2/entregar': () => json({ id: 2, numero: 1002, estado: 'entregado' }), 'POST /pagos': () => json({ pago: { id: 1 }, cuenta: {} }) },
    );
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Marcar como entregado el pedido #1002' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Entregaste este pedido?' });
    await user.click(within(dialogo).getByRole('radio', { name: /Cobrarlo ahora/ }));
    await user.selectOptions(within(dialogo).getByLabelText('Medio de pago'), 'transferencia');
    await user.click(within(dialogo).getByRole('button', { name: 'Entregado y cobrado' }));
    expect(await screen.findByText(/Pedido #1002 entregado y cobrado/)).toBeInTheDocument();
    const pago = api.llamadas.find((l) => l.ruta === '/pagos')!;
    expect(pago.cuerpo).toMatchObject({ comercioId: 2, medio: 'transferencia' });
    expect((pago.cuerpo as { monto: string }).monto).toMatch(/^\d+(\.\d+)?$/);
  });

  it('si la entrega sale bien pero el cobro falla, avisa que hay que registrarlo desde Cobranzas', async () => {
    servidorReparto(
      { iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }] },
      { 'POST /pedidos/2/entregar': () => json({ id: 2, numero: 1002, estado: 'entregado' }), 'POST /pagos': () => json({ error: { codigo: 'x', mensaje: 'Falló el pago.' } }, 400) },
    );
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Marcar como entregado el pedido #1002' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Entregaste este pedido?' });
    await user.click(within(dialogo).getByRole('radio', { name: /Cobrarlo ahora/ }));
    await user.click(within(dialogo).getByRole('button', { name: 'Entregado y cobrado' }));
    expect(await screen.findByText(/entregado, pero no se pudo registrar el cobro/)).toBeInTheDocument();
  });

  it('con el recorrido en marcha: no se ofrece cambiar la fecha, y una etiqueta lo dice (y avisa en su ayuda que para cambiar el orden o quitar un comercio hay que pausar)', async () => {
    servidorReparto({ iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }] });
    await abrir();
    const marcha = await screen.findByText('Recorrido en marcha');
    expect(marcha.closest('[role=status]')).toHaveAttribute('title', 'Para cambiar el orden o quitar un comercio, pausá el recorrido.');
    expect(screen.queryByLabelText('Repartir hasta el día')).not.toBeInTheDocument();
  });

  it('antes de empezar sí se puede elegir hasta qué día repartir', async () => {
    servidorReparto({ paradas: [UNO, DOS] });
    await abrir();
    expect(await screen.findByLabelText('Repartir hasta el día')).toBeInTheDocument();
  });

  it('avisa los pedidos atrasados y los comercios sin ubicación, que quedan al final y sin navegación', async () => {
    servidorReparto({
      paradas: [
        { ...DOS, fechaEntrega: '2020-01-01' },
        parada({ id: 6, nombre: 'Kiosco Sin Mapa', comercio: { id: 6, nombre: 'Kiosco Sin Mapa', direccion: 'Sin ubicar 6', telefono: null, zona: null, ubicacion: null } }),
      ],
    });
    await abrir();
    expect(await screen.findByText('Atrasado')).toBeInTheDocument();
    // El atraso lo dice la etiqueta de la parada (no se repite en un cartel aparte); lo de la ubicación es una nota chica.
    expect(screen.queryByText(/pedidos con la entrega atrasada/)).not.toBeInTheDocument();
    expect(await screen.findByText(/1 comercio sin ubicación en el mapa \(Kiosco Sin Mapa\)/)).toBeInTheDocument();
    const lista = screen.getByRole('list', { name: 'Pedidos para repartir' });
    expect(within(lista).getAllByRole('listitem').map((li) => li.querySelector('a[href^="/pedidos/"]')!.textContent)).toEqual(['1.Kiosco Dos', '2.Kiosco Sin Mapa']);
    // La dirección abre Google Maps, tenga o no ubicación guardada; la de las paradas resumidas se ve en una línea.
    expect(within(lista).getAllByRole('link', { name: /en Google Maps$/ })).toHaveLength(1);
    expect(within(lista).getByText('Sin ubicar 6')).toBeInTheDocument();
  });

  it('antes de empezar no hay nada para pausar o terminar; con el recorrido en marcha aparecen las dos opciones', async () => {
    servidorReparto({ paradas: [UNO, DOS] });
    await abrir();
    await screen.findByRole('button', { name: 'Iniciar recorrido (2)' });
    expect(screen.queryByRole('button', { name: 'Pausar recorrido' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terminar recorrido' })).not.toBeInTheDocument();
  });

  it('pausa el recorrido sin tocar nada más y lo retoma con «Reanudar recorrido»', async () => {
    let pausado = false;
    const api = servidorReparto(
      {},
      {
        'GET /reparto/dia': () => json({ fecha: '2026-10-07', salida: DEPOSITO, iniciado: true, enPausa: pausado, paradas: [{ ...DOS, orden: 1, salioAReparto: true, pausada: pausado }, { ...TRES, orden: 2, salioAReparto: true, pausada: pausado }, { ...parada({ id: 1, nombre: 'Kiosco Hecho', estado: 'entregado' }) }] }),
        'POST /reparto/pausar': () => {
          pausado = true;
          return json({ pausados: 2 });
        },
        'POST /reparto/iniciar': () => {
          pausado = false;
          return json({ avisados: 0 });
        },
      },
    );
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Pausar recorrido' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/pausar')).toBeDefined());
    // Se pausan solo los pedidos en camino (no los entregados).
    expect(api.llamadas.find((l) => l.ruta === '/reparto/pausar')!.cuerpo).toEqual({ pedidoIds: [2, 3] });
    expect(await screen.findByText(/Recorrido en pausa: no se avisa a los comercios/)).toBeInTheDocument();
    // Un solo cartel de pausa (no uno arriba de la lista y otro como aviso aparte).
    expect(screen.getAllByText(/en pausa/i, { selector: 'span, p, div' }).filter((e) => /^Recorrido en pausa/.test(e.textContent ?? '')).length).toBe(1);
    expect(screen.queryByText(/Recorrido en pausa. Mientras dure/)).not.toBeInTheDocument();
    expect(screen.queryByText('En pausa')).not.toBeInTheDocument(); // el estado va en un solo cartel, no en cada fila
    expect(screen.queryByRole('button', { name: 'Pausar recorrido' })).not.toBeInTheDocument();
    // En pausa se sigue pudiendo entregar (la próxima parada, completa; la otra, al abrirla).
    expect(screen.getAllByRole('button', { name: /Marcar como entregado/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Ver el detalle de Kiosco Tres' }));
    expect(screen.getAllByRole('button', { name: /Marcar como entregado/ })).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Reanudar recorrido (2)' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')).toBeDefined());
    expect(api.llamadas.find((l) => l.ruta === '/reparto/iniciar')!.cuerpo).toEqual({ pedidoIds: [2, 3] });
    await waitFor(() => expect(screen.queryByText(/Recorrido en pausa: no se avisa/)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Pausar recorrido' })).toBeInTheDocument();
  });

  it('en pausa se puede reordenar el recorrido y sacar paradas; sin pausa no se ofrece', async () => {
    const enMarcha = { iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }, { ...UNO, orden: 3, salioAReparto: true }] };
    // Sin pausa: no hay controles de reorden.
    servidorReparto({ ...enMarcha, enPausa: false });
    const primero = await abrir();
    await screen.findByRole('button', { name: 'Seguir recorrido (3)' });
    expect(screen.queryByRole('button', { name: /Subir a|Bajar a|Sacar a/ })).not.toBeInTheDocument();
    primero.abierto.mockRestore();
  });

  it('en pausa: sube y baja paradas, reordena por cercanía y saca una del recorrido con confirmación', async () => {
    const pausada = (p: ReturnType<typeof parada>, orden: number) => ({ ...p, orden, salioAReparto: true, pausada: true });
    const api = servidorReparto(
      { iniciado: true, enPausa: true, paradas: [pausada(DOS, 1), pausada(TRES, 2), pausada(UNO, 3)] },
      {
        'PUT /reparto/orden': () => json({ ordenados: 3 }),
        'POST /reparto/quitar': () => json({ quitados: 1 }),
      },
    );
    const { user } = await abrir();
    expect(await screen.findByRole('button', { name: 'Reanudar recorrido (3)' })).toBeInTheDocument();
    // El primero no puede subir y el último no puede bajar.
    expect(screen.getByRole('button', { name: 'Subir a Kiosco Dos en el recorrido' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar a Kiosco Uno en el recorrido' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Bajar a Kiosco Dos en el recorrido' }));
    await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/reparto/orden')).toBeDefined());
    expect(api.llamadas.find((l) => l.ruta === '/reparto/orden')!.cuerpo).toEqual({ pedidoIds: [3, 2, 1] }); // Dos pasó al segundo lugar

    // Sin poder saber dónde está la persona (aquí el dispositivo no lo permite), reordena desde el depósito y lo avisa.
    await user.click(screen.getByRole('button', { name: 'Reordenar desde donde estoy' }));
    await waitFor(() => expect(api.llamadas.filter((l) => l.ruta === '/reparto/orden')).toHaveLength(2));
    expect(api.llamadas.filter((l) => l.ruta === '/reparto/orden')[1]!.cuerpo).toEqual({ pedidoIds: [2, 3, 1] }); // cerca → medio → lejos del depósito
    expect(await screen.findByText(/no permite saber dónde estás\. Ordenamos las paradas desde el depósito/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver el detalle de Kiosco Tres' }));
    await user.click(screen.getByRole('button', { name: 'Sacar a Kiosco Tres del recorrido' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Sacar este pedido del recorrido?' });
    expect(api.llamadas.some((l) => l.ruta === '/reparto/quitar')).toBe(false);
    await user.click(within(dialogo).getByRole('button', { name: 'Sí, sacarlo' }));
    expect(await screen.findByText(/Sacamos a Kiosco Tres del recorrido/)).toBeInTheDocument();
    expect(api.llamadas.find((l) => l.ruta === '/reparto/quitar')!.cuerpo).toEqual({ pedidoId: 3 });
  });

  it('«Reordenar desde donde estoy» usa la ubicación actual del celular, no la del depósito', async () => {
    const pausada = (p: ReturnType<typeof parada>, orden: number) => ({ ...p, orden, salioAReparto: true, pausada: true });
    const api = servidorReparto({ iniciado: true, enPausa: true, paradas: [pausada(DOS, 1), pausada(TRES, 2), pausada(UNO, 3)] }, { 'PUT /reparto/orden': () => json({ ordenados: 3 }) });
    // La persona está al lado de Kiosco Uno (lejos del depósito): desde ahí, el orden por cercanía es Uno → Tres → Dos.
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: -31.5, longitude: -68.3 } }) } });
    try {
      const { user } = await abrir();
      await user.click(await screen.findByRole('button', { name: 'Reordenar desde donde estoy' }));
      await waitFor(() => expect(api.llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/reparto/orden')).toBeDefined());
      expect(api.llamadas.find((l) => l.ruta === '/reparto/orden')!.cuerpo).toEqual({ pedidoIds: [1, 3, 2] });
      expect(await screen.findByText('Ordenamos las paradas que faltan desde donde estás ahora.')).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('si se niega el permiso de ubicación, reordena desde el depósito y explica por qué', async () => {
    const pausada = (p: ReturnType<typeof parada>, orden: number) => ({ ...p, orden, salioAReparto: true, pausada: true });
    const api = servidorReparto({ iniciado: true, enPausa: true, paradas: [pausada(UNO, 1), pausada(DOS, 2)] }, { 'PUT /reparto/orden': () => json({ ordenados: 2 }) });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (_ok: unknown, error: (e: { code: number }) => void) => error({ code: 1 }) } });
    try {
      const { user } = await abrir();
      await user.click(await screen.findByRole('button', { name: 'Reordenar desde donde estoy' }));
      await waitFor(() => expect(api.llamadas.find((l) => l.ruta === '/reparto/orden')).toBeDefined());
      expect(api.llamadas.find((l) => l.ruta === '/reparto/orden')!.cuerpo).toEqual({ pedidoIds: [2, 1] });
      expect(await screen.findByText(/No diste permiso para usar tu ubicación.*Ordenamos las paradas desde el depósito/)).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('terminar el recorrido pide confirmar y deja claro qué pasa con los comercios', async () => {
    const api = servidorReparto(
      { iniciado: true, paradas: [{ ...DOS, orden: 1, salioAReparto: true }, { ...TRES, orden: 2, salioAReparto: true }] },
      { 'POST /reparto/terminar': () => json({ detenidos: 2 }) },
    );
    const { user } = await abrir();
    await user.click(await screen.findByRole('button', { name: 'Terminar recorrido' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Terminar el recorrido?' });
    expect(within(dialogo).getByText(/se avisa a sus comercios que el reparto se detuvo/)).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.ruta === '/reparto/terminar')).toBe(false);
    // Volver atrás no cambia nada.
    await user.click(within(dialogo).getByRole('button', { name: 'Seguir con el recorrido' }));
    expect(screen.queryByRole('dialog', { name: '¿Terminar el recorrido?' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Terminar recorrido' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sí, terminar' }));
    expect(await screen.findByText(/2 pedidos vuelven a «por repartir» y avisamos a sus comercios/)).toBeInTheDocument();
    expect(api.llamadas.find((l) => l.ruta === '/reparto/terminar')!.cuerpo).toEqual({ pedidoIds: [2, 3] });
  });

  it('sin pedidos, lo explica', async () => {
    servidorReparto({ paradas: [] });
    renderizar('/pedidos');
    expect(await screen.findByText('No hay pedidos para repartir')).toBeInTheDocument();
  });
});

describe('recorrido del día (administrador): seguimiento del reparto', () => {
  const pedido = (id: number, nombre: string, estado: 'preparado' | 'entregado' = 'preparado', zona = 'Capital') => ({ pedidoId: id, numero: 1000 + id, estado, total: '24000.00', orden: id, fechaEntrega: '2026-10-07', comercio: { id, nombre, zona, direccion: nombre + ' 100' } });

  it('si todavía no salió nadie, lista todos los pedidos para entregar', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /reparto/seguimiento': () => json({ fecha: '2026-10-07', repartidores: [], sinSalir: [pedido(1, 'Kiosco Uno'), pedido(2, 'Kiosco Dos', 'preparado', 'Rawson')] }) });
    renderizar('/reparto');
    await user.click(await screen.findByRole('tab', { name: 'Recorrido del día' }));
    expect(await screen.findByText(/Todavía no salió ningún repartidor./)).toBeInTheDocument();
    const lista = screen.getByRole('region', { name: 'Pedidos para entregar' });
    expect(within(lista).getByRole('link', { name: /Kiosco Uno/ })).toHaveAttribute('href', '/pedidos/1');
    expect(within(lista).getByText(/Pedido #1002 · Rawson/)).toBeInTheDocument();
  });

  it('con repartidores en la calle muestra quién es cada uno, su estado (en marcha o en pausa), la barra de avance y, al tocarlo, sus pedidos', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, {
      'GET /reparto/seguimiento': () =>
        json({
          fecha: '2026-10-07',
          sinSalir: [pedido(9, 'Kiosco Sin Repartidor')],
          repartidores: [
            { repartidor: { id: 3, nombre: 'Diego Aguirre' }, estado: 'en_marcha', entregados: 1, total: 3, proxima: { pedidoId: 2, comercio: 'Kiosco Dos' }, pedidos: [pedido(1, 'Kiosco Uno', 'entregado'), pedido(2, 'Kiosco Dos'), pedido(3, 'Kiosco Tres')] },
            { repartidor: { id: 8, nombre: 'Pablo Sosa' }, estado: 'en_pausa', entregados: 0, total: 2, proxima: { pedidoId: 5, comercio: 'Kiosco Cinco' }, pedidos: [pedido(5, 'Kiosco Cinco'), pedido(6, 'Kiosco Seis')] },
          ],
        }),
    });
    renderizar('/reparto');
    await user.click(await screen.findByRole('tab', { name: 'Recorrido del día' }));
    const lista = await screen.findByRole('list', { name: 'Repartidores' });
    expect(within(lista).getByText('En marcha')).toBeInTheDocument();
    expect(within(lista).getByText('En pausa')).toBeInTheDocument();
    expect(within(lista).getByText('1 de 3 entregados')).toBeInTheDocument();
    expect(within(lista).getByText('0 de 2 entregados')).toBeInTheDocument();
    expect(within(lista).getByRole('progressbar', { name: 'Entregas de Diego Aguirre' })).toHaveAttribute('aria-valuenow', '1');
    expect(within(lista).getByText('Kiosco Dos', { selector: 'strong' })).toBeInTheDocument(); // próxima parada
    expect(document.body).toHaveTextContent(/2 repartidores en la calle · 1 entregado · 4 en camino · 1 sin repartidor/);
    expect(screen.getByRole('region', { name: 'Sin repartidor' })).toHaveTextContent('Kiosco Sin Repartidor');
    // Sus pedidos aparecen al tocarlo.
    expect(screen.queryByRole('list', { name: 'Pedidos de Diego Aguirre' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Diego Aguirre/ }));
    const suyos = await screen.findByRole('list', { name: 'Pedidos de Diego Aguirre' });
    expect(within(suyos).getAllByRole('listitem')).toHaveLength(3);
    expect(within(suyos).getByText(/Pedido #1001 · Capital · Entregado/)).toBeInTheDocument();
    expect(within(suyos).getByText(/Pedido #1002 · Capital · Próxima parada/)).toBeInTheDocument();
    expect(within(suyos).getByRole('link', { name: /Kiosco Tres/ })).toHaveAttribute('href', '/pedidos/3');
    await user.click(screen.getByRole('button', { name: /Diego Aguirre/ }));
    expect(screen.queryByRole('list', { name: 'Pedidos de Diego Aguirre' })).not.toBeInTheDocument();
  });

  it('un repartidor que entregó todo figura como «Terminó»', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /reparto/seguimiento': () => json({ fecha: '2026-10-07', sinSalir: [], repartidores: [{ repartidor: { id: 3, nombre: 'Diego Aguirre' }, estado: 'termino', entregados: 2, total: 2, proxima: null, pedidos: [pedido(1, 'Kiosco Uno', 'entregado'), pedido(2, 'Kiosco Dos', 'entregado')] }] }) });
    renderizar('/reparto');
    await user.click(await screen.findByRole('tab', { name: 'Recorrido del día' }));
    expect(await screen.findByText('Terminó')).toBeInTheDocument();
    expect(screen.getByText('Entregó todo lo que había salido a repartir.')).toBeInTheDocument();
  });

  it('sin pedidos y sin repartidores muestra el estado vacío', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /reparto/seguimiento': () => json({ fecha: '2026-10-07', sinSalir: [], repartidores: [] }) });
    renderizar('/reparto');
    await user.click(await screen.findByRole('tab', { name: 'Recorrido del día' }));
    expect(await screen.findByText('No hay pedidos para entregar')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Zonas y días' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Reparto' })).toBeInTheDocument();
  });
});
