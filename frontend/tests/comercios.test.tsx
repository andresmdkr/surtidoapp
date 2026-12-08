import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { COMERCIOS, ZONAS, detalle } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_COMERCIO, PERFIL_REPARTIDOR, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length, numero = 1, limite = 20): Pagina<T> => ({ datos, total, pagina: numero, limite });

function servidor(perfil = PERFIL_ADMIN, extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(perfil),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /zonas': () => json(ZONAS),
    'GET /comercios': () => json(pagina(COMERCIOS)),
    ...extra,
  });
}
const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined =>
  llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;
const tablaCargada = async (): Promise<HTMLElement> => {
  const tabla = await screen.findByRole('table', { name: 'Comercios' });
  await within(tabla).findByText('Kiosco Don Pepe');
  return tabla;
};

describe('lista de comercios', () => {
  it('muestra cada comercio con su CUIT, dirección, zona, condición, deuda, vencido y estado', async () => {
    servidor();
    renderizar('/comercios');
    expect(await screen.findByRole('heading', { level: 1, name: 'Comercios' })).toBeInTheDocument();
    const tabla = await tablaCargada();
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas).toHaveLength(4);

    const pepe = within(filas[0]!);
    expect(pepe.getByText(/20-12345678-6 · Av\. Ignacio de la Roza/)).toBeInTheDocument();
    expect(pepe.getByText('Capital · Centro')).toBeInTheDocument();
    expect(pepe.getByText('Monotributo')).toBeInTheDocument();
    expect(pepe.getByText('$300.000')).toBeInTheDocument();
    expect(pepe.getByText('Límite $1.500.000')).toBeInTheDocument();
    expect(pepe.getByText('Activo')).toBeInTheDocument();

    const pinos = within(filas[1]!);
    expect(pinos.getByText('Responsable Inscripto')).toBeInTheDocument();
    expect(pinos.getByText('$850.000')).toHaveClass('text-error'); // deuda vencida en rojo

    const tito = within(filas[2]!);
    expect(tito.getByText('Solo contado')).toBeInTheDocument();
    expect(tito.getByText('Sin zona')).toBeInTheDocument();
    expect(tito.getByText('Sin CUIT ni dirección')).toBeInTheDocument();

    const sol = within(filas[3]!);
    expect(sol.getByText('Sin tope de crédito')).toBeInTheDocument();
    expect(sol.getByText('Inactivo')).toBeInTheDocument();
    expect(screen.getByText('4 comercios.')).toBeInTheDocument();
  });

  it('filtra por texto, zona, condición, deuda y estado, y vuelve a la página 1', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/comercios');
    await tablaCargada();

    await user.type(screen.getByLabelText('Buscar comercio'), 'pinos');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')?.buscar).toBe('pinos'));
    await user.selectOptions(screen.getByLabelText('Zona'), 'Rivadavia');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')?.zonaId).toBe('2'));
    await user.selectOptions(screen.getByLabelText('Condición frente al IVA'), 'Responsable Inscripto');
    await user.selectOptions(screen.getByLabelText('Deuda'), 'Con deuda vencida');
    await user.selectOptions(screen.getByLabelText('Estado'), 'Inactivos');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')).toMatchObject({ buscar: 'pinos', zonaId: '2', condicionIva: 'responsable_inscripto', deuda: 'vencida', estado: 'inactivos', pagina: '1' }));

    await user.selectOptions(screen.getByLabelText('Zona'), 'Sin zona');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')?.zonaId).toBe('sin'));
  });

  it('ordena por deuda al tocar el encabezado', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/comercios');
    await tablaCargada();
    await user.click(screen.getByRole('button', { name: /Deuda y crédito/ }));
    await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')).toMatchObject({ orden: 'saldo', direccion: 'desc' }));
    expect(screen.getByRole('columnheader', { name: /Deuda y crédito/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('arranca filtrado por zona cuando se llega desde Reparto (?zonaId=)', async () => {
    const { llamadas } = servidor();
    renderizar('/comercios?zonaId=2');
    await tablaCargada();
    expect(ultimaConsulta(llamadas, '/comercios')?.zonaId).toBe('2');
    expect(await screen.findByLabelText('Zona')).toHaveValue('2');
  });

  it('un clic en el comercio abre su detalle', async () => {
    const user = userEvent.setup();
    servidor(PERFIL_ADMIN, { 'GET /comercios/1': () => json(detalle()) });
    renderizar('/comercios');
    await tablaCargada();
    await user.click(screen.getByRole('link', { name: 'Kiosco Don Pepe' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Kiosco Don Pepe' })).toBeInTheDocument();
  });

  it('el vendedor y el repartidor ven la lista (con deuda) pero no pueden crear comercios', async () => {
    for (const perfil of [PERFIL_VENDEDOR, PERFIL_REPARTIDOR]) {
      servidor(perfil);
      const { unmount } = renderizar('/comercios');
      await tablaCargada();
      expect(screen.queryByRole('button', { name: 'Nuevo comercio' })).not.toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: /Vencido/ })).toBeInTheDocument();
      unmount();
    }
  });

  it('el comercio no accede a esta sección', async () => {
    servidor(PERFIL_COMERCIO);
    renderizar('/comercios');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });

  it('muestra mensajes cuando no hay resultados o falla la carga', async () => {
    servidor(PERFIL_ADMIN, { 'GET /comercios': () => json(pagina([])) });
    const { unmount } = renderizar('/comercios');
    expect(await screen.findByText('Todavía no cargaste comercios')).toBeInTheDocument();
    unmount();
    servidor(PERFIL_ADMIN, { 'GET /comercios': () => errorApi(500, 'ERROR_INTERNO') });
    renderizar('/comercios');
    expect(await screen.findByText(/No se pudo cargar la lista de comercios/)).toBeInTheDocument();
  });
});

describe('alta de comercios', () => {
  async function abrirFormulario(extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
    const user = userEvent.setup();
    const servidorFalso = servidor(PERFIL_ADMIN, extra);
    renderizar('/comercios');
    await tablaCargada();
    await user.click(screen.getByRole('button', { name: 'Nuevo comercio' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Nuevo comercio' });
    return { user, dialogo, ...servidorFalso };
  }

  it('valida nombre, CUIT (obligatorio salvo consumidor final), email, teléfono y límite antes de enviar', async () => {
    const { user, dialogo, llamadas } = await abrirFormulario();
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));
    expect(await within(dialogo).findByText('Escribí el nombre del comercio')).toBeInTheDocument();
    expect(within(dialogo).getByText('El CUIT es obligatorio para esta condición frente al IVA')).toBeInTheDocument();

    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), 'Kiosco Prueba');
    await user.type(within(dialogo).getByLabelText('CUIT'), '20-12345678-0');
    await user.type(within(dialogo).getByLabelText('Teléfono'), 'llamar');
    await user.type(within(dialogo).getByLabelText('Email'), 'no-es-email');
    await user.click(within(dialogo).getByLabelText('Con límite de crédito.', { exact: false }));
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));
    expect(await within(dialogo).findByText('El CUIT no es válido (revisá los 11 dígitos)')).toBeInTheDocument();
    expect(within(dialogo).getByText('Solo números, espacios, + y -')).toBeInTheDocument();
    expect(within(dialogo).getByText('El email no es válido')).toBeInTheDocument();
    expect(within(dialogo).getByText('Escribí un monto mayor a cero')).toBeInTheDocument();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/comercios')).toBe(false);

    // Para un consumidor final el CUIT es opcional.
    await user.selectOptions(within(dialogo).getByLabelText('Condición frente al IVA'), 'Consumidor Final');
    expect(within(dialogo).queryByText('El CUIT no es válido (revisá los 11 dígitos)')).not.toBeInTheDocument();
    expect(within(dialogo).getByText('Opcional para consumidores finales')).toBeInTheDocument();
  });

  it('crea el comercio con los datos normalizados (CUIT con guiones, límite en formato de importe) y abre su detalle', async () => {
    const creado = detalle({ id: 77, nombre: 'Kiosco Nuevo' });
    const { user, dialogo, llamadas } = await abrirFormulario({
      'POST /comercios': () => json(creado, 201),
      'GET /comercios/77': () => json(creado),
    });
    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), '  Kiosco Nuevo ');
    await user.type(within(dialogo).getByLabelText('CUIT'), '30500010912');
    await user.selectOptions(within(dialogo).getByLabelText('Condición frente al IVA'), 'Responsable Inscripto');
    await user.selectOptions(within(dialogo).getByLabelText('Zona de reparto'), 'Rivadavia');
    expect(within(dialogo).getByText('martes y jueves')).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Dirección'), 'Calle 1 123');
    await user.type(within(dialogo).getByLabelText('Teléfono'), '264 4123-456');
    await user.click(within(dialogo).getByLabelText('Con límite de crédito.', { exact: false }));
    await user.type(within(dialogo).getByLabelText('Límite de crédito'), '1.500.000');
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Kiosco Nuevo' })).toBeInTheDocument();
    expect(await screen.findByText(/Creamos “Kiosco Nuevo”/)).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/comercios')?.cuerpo).toEqual({
      nombre: 'Kiosco Nuevo',
      razonSocial: null,
      cuit: '30-50001091-2',
      condicionIva: 'responsable_inscripto',
      direccion: 'Calle 1 123',
      telefono: '264 4123-456',
      email: null,
      contacto: null,
      zonaId: 2,
      preventistaId: null,
      limiteCredito: '1500000.00',
    });
  });

  it('por defecto el comercio nuevo es de solo contado; también se puede dejar sin tope', async () => {
    const { user, dialogo, llamadas } = await abrirFormulario({ 'POST /comercios': () => json(detalle({ id: 78 }), 201), 'GET /comercios/78': () => json(detalle({ id: 78 })) });
    expect(within(dialogo).getByLabelText('Solo contado.', { exact: false })).toBeChecked();
    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), 'Sin crédito');
    await user.type(within(dialogo).getByLabelText('CUIT'), '20123456786');
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));
    await screen.findByRole('heading', { level: 1, name: /Kiosco Don Pepe/ });
    expect((llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/comercios')?.cuerpo as { limiteCredito: string | null }).limiteCredito).toBe('0');
  });

  it('muestra bajo el campo cuando el CUIT ya existe y deja la ventana abierta', async () => {
    const { user, dialogo } = await abrirFormulario({ 'POST /comercios': () => errorApi(409, 'CUIT_EN_USO', 'Ya existe un comercio con ese CUIT') });
    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), 'Repetido');
    await user.type(within(dialogo).getByLabelText('CUIT'), '20-12345678-6');
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));
    expect(await within(dialogo).findByText('Ya hay un comercio con ese CUIT')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Nuevo comercio' })).toBeInTheDocument();
  });

  it('los errores de un campo se limpian al corregirlo', async () => {
    const { user, dialogo } = await abrirFormulario();
    await user.click(within(dialogo).getByRole('button', { name: 'Crear comercio' }));
    expect(await within(dialogo).findByText('Escribí el nombre del comercio')).toBeInTheDocument();
    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), 'K');
    expect(within(dialogo).queryByText('Escribí el nombre del comercio')).not.toBeInTheDocument();
  });
});

describe('detalle del comercio', () => {
  function servidorDetalle(perfil = PERFIL_ADMIN, d = detalle(), extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
    return servidor(perfil, { 'GET /comercios/1': () => json(d), ...extra });
  }

  it('muestra los datos, el reparto con su próxima entrega, la cuenta corriente, la actividad y los usuarios', async () => {
    servidorDetalle();
    renderizar('/comercios/1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Kiosco Don Pepe' })).toBeInTheDocument();

    const datos = screen.getByRole('region', { name: 'Datos del comercio' });
    expect(within(datos).getByText('20-12345678-6')).toBeInTheDocument();
    expect(within(datos).getByText('Av. Ignacio de la Roza 480 Este, San Juan')).toBeInTheDocument();
    expect(within(datos).getByText('15/09/2025')).toBeInTheDocument();

    const reparto = screen.getByRole('region', { name: 'Reparto' });
    expect(within(reparto).getByText('Capital · Centro')).toBeInTheDocument();
    expect(within(reparto).getByText('lunes, miércoles y viernes')).toBeInTheDocument();
    expect(within(reparto).getByText('miércoles 07/10/2026')).toBeInTheDocument();

    const cuenta = screen.getByRole('region', { name: 'Cuenta corriente' });
    expect(within(cuenta).getByText('Saldo (lo que debe)').nextSibling).toHaveTextContent('$300.000');
    expect(within(cuenta).getByText('Límite de crédito').nextSibling).toHaveTextContent('$1.500.000');
    expect(within(cuenta).getByText('Crédito disponible').nextSibling).toHaveTextContent('$1.200.000');
    expect(within(cuenta).getByRole('meter', { name: 'Crédito utilizado' })).toHaveAttribute('aria-valuenow', '20');

    const actividad = screen.getByRole('region', { name: 'Actividad' });
    expect(within(actividad).getByText('48')).toBeInTheDocument();
    expect(within(actividad).getByText('$12.500.000')).toBeInTheDocument();

    const usuarios = screen.getByRole('region', { name: 'Usuarios con acceso' });
    expect(within(usuarios).getByText('kiosco.don.pepe@example.com', { exact: false })).toBeInTheDocument();
    expect(within(usuarios).getByText('Inactivo')).toBeInTheDocument();
    expect(within(usuarios).getByText('Contraseña temporal')).toBeInTheDocument();
  });

  it('lo que debe, lo que puede pedir y el último pedido llevan a la cuenta del comercio y a ese pedido', async () => {
    servidorDetalle();
    renderizar('/comercios/1');
    await screen.findByRole('heading', { level: 1, name: 'Kiosco Don Pepe' });
    expect(screen.getByRole('link', { name: /^Ver la cuenta corriente de Kiosco Don Pepe: Debe/ })).toHaveAttribute('href', '/cobranzas/1');
    expect(screen.getByRole('link', { name: /^Ver la cuenta corriente de Kiosco Don Pepe: Puede pedir/ })).toHaveAttribute('href', '/cobranzas/1');
    expect(screen.getByRole('link', { name: /^Ver el último pedido: Último pedido/ })).toHaveAttribute('href', '/pedidos/1545');
    // En computadora, la tarjeta de la cuenta y la fecha del último pedido también son enlaces.
    expect(within(screen.getByRole('region', { name: 'Cuenta corriente' })).getByRole('link', { name: 'Ver cuenta →' })).toHaveAttribute('href', '/cobranzas/1');
    expect(within(screen.getByRole('region', { name: 'Actividad' })).getByRole('link', { name: '05/10/2026' })).toHaveAttribute('href', '/pedidos/1545');
  });

  it('quien no puede ver las cuentas (el repartidor) no tiene enlace a la cuenta, pero sí al último pedido', async () => {
    servidorDetalle(PERFIL_REPARTIDOR);
    renderizar('/comercios/1');
    await screen.findByRole('heading', { level: 1, name: 'Kiosco Don Pepe' });
    expect(screen.queryByRole('link', { name: /Ver la cuenta corriente/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Ver el último pedido/ })).toHaveAttribute('href', '/pedidos/1545');
  });

  it('señala la deuda vencida y cuando se superó el límite de crédito', async () => {
    servidorDetalle(PERFIL_ADMIN, detalle({ cuenta: { saldo: '1800000.00', vencido: '400000.00', limiteCredito: '1500000.00', creditoDisponible: '-300000.00', excedido: true } }));
    renderizar('/comercios/1');
    expect(await screen.findByText('Deuda vencida $400.000')).toBeInTheDocument();
    expect(screen.getByText('Superó su límite de crédito')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Cuenta corriente' })).getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
  });

  it('un comercio de solo contado o sin tope lo dice en lugar de mostrar una barra', async () => {
    servidorDetalle(PERFIL_ADMIN, detalle({ cuenta: { saldo: '0.00', vencido: '0.00', limiteCredito: '0.00', creditoDisponible: '0.00', excedido: false } }));
    renderizar('/comercios/1');
    const cuenta = await screen.findByRole('region', { name: 'Cuenta corriente' });
    expect(within(cuenta).getAllByText('Solo contado').length).toBeGreaterThan(0);
    expect(within(cuenta).queryByRole('meter')).not.toBeInTheDocument();
  });

  it('sin zona, avisa que falta asignarla', async () => {
    servidorDetalle(PERFIL_ADMIN, detalle({ zona: null, zonaDetalle: null }));
    renderizar('/comercios/1');
    expect(await screen.findByText(/Todavía no tiene zona de reparto/)).toBeInTheDocument();
  });

  it('el vendedor ve la cuenta y los datos pero no los usuarios ni los botones de edición', async () => {
    servidorDetalle(PERFIL_VENDEDOR, detalle({ usuarios: undefined }));
    renderizar('/comercios/1');
    await screen.findByRole('heading', { level: 1, name: 'Kiosco Don Pepe' });
    expect(screen.getByRole('region', { name: 'Cuenta corriente' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Usuarios con acceso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar datos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).not.toBeInTheDocument();
  });

  it('un comercio inexistente muestra un mensaje y un enlace para volver', async () => {
    servidor(PERFIL_ADMIN, { 'GET /comercios/999': () => errorApi(404, 'NO_ENCONTRADO', 'El comercio no existe') });
    renderizar('/comercios/999');
    expect(await screen.findByRole('heading', { name: 'No encontramos ese comercio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a comercios' })).toBeInTheDocument();
  });

  it('edita los datos y el límite de crédito, y guarda el cambio', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDetalle(PERFIL_ADMIN, detalle(), { 'PATCH /comercios/1': () => json(detalle({ nombre: 'Don Pepe SRL' })) });
    renderizar('/comercios/1');
    await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar comercio' });
    expect(within(dialogo).getByLabelText('Nombre del comercio')).toHaveValue('Kiosco Don Pepe');
    expect(within(dialogo).getByLabelText('CUIT')).toHaveValue('20-12345678-6');
    expect(within(dialogo).getByLabelText('Con límite de crédito.', { exact: false })).toBeChecked();
    expect(within(dialogo).getByLabelText('Límite de crédito')).toHaveValue('1500000');

    await user.clear(within(dialogo).getByLabelText('Nombre del comercio'));
    await user.type(within(dialogo).getByLabelText('Nombre del comercio'), 'Don Pepe SRL');
    await user.clear(within(dialogo).getByLabelText('Límite de crédito'));
    await user.type(within(dialogo).getByLabelText('Límite de crédito'), '2000000');
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Guardamos los cambios.')).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toMatchObject({ nombre: 'Don Pepe SRL', limiteCredito: '2000000.00', cuit: '20-12345678-6', zonaId: 1 });
  });

  describe('baja y reactivación', () => {
    it('pide confirmación explicando qué pasa y da de baja el comercio', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorDetalle(PERFIL_ADMIN, detalle(), { 'PATCH /comercios/1': () => json(detalle({ activo: false })) });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Dar de baja' }));
      const dialogo = await screen.findByRole('dialog', { name: '¿Dar de baja el comercio?' });
      expect(within(dialogo).getByText(/sus usuarios no van a poder ingresar/)).toBeInTheDocument();
      expect(within(dialogo).getByText(/todavía debe \$300\.000/)).toBeInTheDocument();
      await user.click(within(dialogo).getByRole('button', { name: 'Sí, dar de baja' }));
      expect(await screen.findByText('Dimos de baja al comercio y desactivamos a sus usuarios.')).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toEqual({ activo: false });
    });

    it('si tiene pedidos en curso, muestra el motivo que da el servidor', async () => {
      const user = userEvent.setup();
      servidorDetalle(PERFIL_ADMIN, detalle(), { 'PATCH /comercios/1': () => errorApi(409, 'COMERCIO_CON_PEDIDOS_ABIERTOS', 'El comercio tiene 2 pedidos en curso. Entregalos o cancelalos antes de darlo de baja.') });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Dar de baja' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, dar de baja' }));
      expect(await screen.findByText(/tiene 2 pedidos en curso/)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('un comercio inactivo ofrece reactivarlo y avisa que sus usuarios siguen desactivados', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorDetalle(PERFIL_ADMIN, detalle({ activo: false }), { 'PATCH /comercios/1': () => json(detalle({ activo: true })) });
      renderizar('/comercios/1');
      const reactivar = await screen.findByRole('button', { name: 'Reactivar comercio' });
      expect(screen.queryByRole('button', { name: 'Agregar usuario' })).not.toBeInTheDocument();
      await user.click(reactivar);
      expect(await screen.findByText(/Sus usuarios siguen desactivados/)).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toEqual({ activo: true });
    });
  });

  describe('usuarios del comercio', () => {
    it('agrega un usuario y muestra la contraseña temporal una sola vez', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorDetalle(PERFIL_ADMIN, detalle(), {
        'POST /usuarios': () => json({ usuario: { id: 99, nombre: 'Laura Gómez', email: 'laura@example.com', rol: 'comercio', activo: true, comercioId: 1, comercioNombre: 'Kiosco Don Pepe', debeCambiarPassword: true, ultimoAccesoEn: null, creadoEn: '2026-10-05T12:00:00Z' }, passwordTemporal: 'Ab7kQ2mXz9pW' }, 201),
      });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Agregar usuario' }));
      const alta = await screen.findByRole('dialog', { name: 'Nuevo usuario' });
      expect(within(alta).queryByLabelText('Rol')).not.toBeInTheDocument(); // el rol ya está fijado: comercio

      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));
      expect(await within(alta).findByText('Escribí el nombre de la persona')).toBeInTheDocument();
      expect(within(alta).getByText('Escribí un email válido')).toBeInTheDocument();

      await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Laura Gómez');
      await user.type(within(alta).getByLabelText('Email'), 'laura@example.com');
      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));

      const temporal = await screen.findByRole('dialog', { name: 'Contraseña temporal' });
      expect(within(temporal).getByText('Ab7kQ2mXz9pW')).toBeInTheDocument();
      expect(within(temporal).getByText('laura@example.com')).toBeInTheDocument();
      expect(within(temporal).getByText(/se muestra una sola vez/)).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/usuarios')?.cuerpo).toEqual({ nombre: 'Laura Gómez', email: 'laura@example.com', rol: 'comercio', comercioId: 1, comisionPorcentaje: null });

      await user.click(within(temporal).getByRole('button', { name: 'Listo, ya la copié' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('avisa cuando el email ya está en uso', async () => {
      const user = userEvent.setup();
      servidorDetalle(PERFIL_ADMIN, detalle(), { 'POST /usuarios': () => errorApi(409, 'EMAIL_EN_USO', 'Ya existe') });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Agregar usuario' }));
      const alta = await screen.findByRole('dialog', { name: 'Nuevo usuario' });
      await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Repetido Uno');
      await user.type(within(alta).getByLabelText('Email'), 'admin@marquez.test');
      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));
      expect(await within(alta).findByText('Ya existe un usuario con ese email')).toBeInTheDocument();
    });

    it('restablece la contraseña previa confirmación y muestra la nueva temporal', async () => {
      const user = userEvent.setup();
      servidorDetalle(PERFIL_ADMIN, detalle(), { 'POST /usuarios/20/restablecer-password': () => json({ passwordTemporal: 'Nuev0Temp2026' }) });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Restablecer la contraseña de José Ferreyra' }));
      expect(screen.getByText('¿Generar una contraseña nueva?')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Sí, generar' }));
      const temporal = await screen.findByRole('dialog', { name: 'Contraseña temporal' });
      expect(within(temporal).getByText('Nuev0Temp2026')).toBeInTheDocument();
    });

    it('activa y desactiva usuarios', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidorDetalle(PERFIL_ADMIN, detalle(), { 'PATCH /usuarios/20': () => json({}), 'PATCH /usuarios/36': () => json({}) });
      renderizar('/comercios/1');
      await user.click(await screen.findByRole('button', { name: 'Desactivar a José Ferreyra' }));
      await user.click(await screen.findByRole('button', { name: 'Activar a Carla Ferreyra' }));
      await waitFor(() => expect(llamadas.filter((l) => l.metodo === 'PATCH').map((l) => [l.ruta, l.cuerpo])).toEqual([['/usuarios/20', { activo: false }], ['/usuarios/36', { activo: true }]]));
    });
  });
});
