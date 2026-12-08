import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EstadoFacturacion } from '../src/api/facturas';
import { COBROS, cobro, detalle, DISTRIBUIDORAS, PLANES, RESUMEN_PLATAFORMA, SUSCRIPCION_AL_DIA, SUSCRIPCION_EN_MORA } from './datos-plataforma';
import { renderizar } from './renderizar';
import { ultimoSocket } from './socket-falso';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_DUENO, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

function servidorDueno(extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_DUENO),
    'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
    'GET /plataforma/resumen': () => json(RESUMEN_PLATAFORMA),
    'GET /plataforma/distribuidoras': () => json(DISTRIBUIDORAS),
    'GET /plataforma/planes': () => json(PLANES),
    'GET /plataforma/cobros': () => json({ datos: COBROS, total: COBROS.length, pagina: 1, limite: 20 }),
    ...extra,
  });
}
const ultima = (llamadas: LlamadaRegistrada[], metodo: string, ruta: string): LlamadaRegistrada | undefined => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta).at(-1);

describe('panel del dueño de SurtidoAPP', () => {
  it('el dueño ve solo el menú de la plataforma y su resumen', async () => {
    servidorDueno();
    renderizar('/');
    expect(await screen.findByRole('link', { name: 'Distribuidoras' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cobros del servicio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Planes' })).toBeInTheDocument();
    for (const oculto of ['Pedidos', 'Comercios', 'Catálogo y precios', 'Stock', 'Cobranzas', 'Facturación', 'Reportes', 'Usuarios', 'Mi suscripción']) {
      expect(screen.queryByRole('link', { name: oculto })).not.toBeInTheDocument();
    }
    expect(await screen.findByText('Distribuidoras activas')).toBeInTheDocument();
    expect(await screen.findByText('1 suspendidas · 0 de baja')).toBeInTheDocument();
    const mora = screen.getByRole('region', { name: 'Distribuidoras en mora' });
    expect(await within(mora).findByRole('link', { name: 'Distribuidora Del Sur' })).toHaveAttribute('href', '/distribuidoras/2');
    expect(within(mora).getByText('56 días de atraso')).toBeInTheDocument();
  });

  it('un administrador de distribuidora no ve el panel ni entra por la dirección', async () => {
    instalarServidorFalso({ ...rutasConSesion(PERFIL_ADMIN), 'GET /stock/alertas': () => json({ datos: [], total: 0 }), 'GET /suscripcion': () => json(SUSCRIPCION_AL_DIA) });
    renderizar('/distribuidoras');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Distribuidoras' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mi suscripción' })).toBeInTheDocument();
  });

  it('lista las distribuidoras con su estado, plan y cumplimiento, y filtra por estado', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno();
    renderizar('/distribuidoras');
    const tabla = await screen.findByRole('table', { name: 'Distribuidoras' });
    await within(tabla).findByText('Distribuidora Del Sur');
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas).toHaveLength(3);
    expect(within(filas[0]!).getByText('Activa')).toBeInTheDocument();
    expect(within(filas[0]!).getByText('100 %')).toBeInTheDocument();
    expect(within(filas[1]!).getByText('50 %')).toBeInTheDocument();
    expect(within(filas[1]!).getByText(/Debe \$48\.000/)).toBeInTheDocument();
    expect(within(filas[1]!).getByText('Nunca ingresó')).toBeInTheDocument();
    expect(within(filas[2]!).getByText('Suspendida')).toBeInTheDocument();
    expect(within(filas[2]!).getByText('No se cobra')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Estado del servicio'), 'Suspendida');
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/plataforma/distribuidoras').at(-1)?.consulta).toMatchObject({ estado: 'suspendida' }));
  });

  it('da de alta una distribuidora y muestra la contraseña temporal del administrador una sola vez', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({
      'POST /plataforma/distribuidoras': () => json({ distribuidora: DISTRIBUIDORAS[1], admin: { email: 'carolina@delsur.example.com', passwordTemporal: 'Xk4pR8vNq2Ty' } }, 201),
      'GET /plataforma/distribuidoras/2': () => json(detalle()),
    });
    renderizar('/distribuidoras');
    await user.click(await screen.findByRole('button', { name: 'Nueva distribuidora' }));
    const alta = await screen.findByRole('dialog', { name: 'Nueva distribuidora' });

    await user.click(within(alta).getByRole('button', { name: 'Crear distribuidora' }));
    expect(await within(alta).findByText('Escribí el nombre de la distribuidora')).toBeInTheDocument();
    expect(within(alta).getByText('Escribí el nombre del administrador')).toBeInTheDocument();
    expect(within(alta).getByText('El email no es válido')).toBeInTheDocument();

    await user.type(within(alta).getByLabelText('Nombre comercial'), 'Distribuidora Del Sur');
    await user.type(within(alta).getByLabelText('Razón social'), 'Del Sur Distribuciones S.R.L.');
    await user.type(within(alta).getByLabelText('CUIT'), '30715000004');
    await user.type(within(alta).getByLabelText('Domicilio comercial'), 'Av. San Martín 850, Mendoza');
    await user.type(within(alta).getByLabelText('Punto de venta'), '1');
    await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Carolina Benítez');
    await user.type(within(alta).getByLabelText('Email'), 'carolina@delsur.example.com');
    await user.selectOptions(within(alta).getByLabelText('Plan'), 'Estándar · $48.000');
    await user.click(within(alta).getByRole('button', { name: 'Crear distribuidora' }));

    const temporal = await screen.findByRole('dialog', { name: 'Contraseña temporal' });
    expect(within(temporal).getByText('Xk4pR8vNq2Ty')).toBeInTheDocument();
    expect(ultima(llamadas, 'POST', '/plataforma/distribuidoras')?.cuerpo).toEqual({
      nombre: 'Distribuidora Del Sur',
      razonSocial: 'Del Sur Distribuciones S.R.L.',
      cuit: '30-71500000-4',
      condicionIva: 'responsable_inscripto',
      domicilio: 'Av. San Martín 850, Mendoza',
      puntoVenta: 1,
      admin: { nombre: 'Carolina Benítez', email: 'carolina@delsur.example.com' },
      planId: 1,
      precioMensual: null,
      diaVencimiento: 10,
    });
    // Al cerrar, va a la ficha de la distribuidora nueva.
    await user.click(within(temporal).getByRole('button', { name: 'Listo, ya la copié' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Distribuidora Del Sur' })).toBeInTheDocument();
  });

  it('marca el email repetido en su campo', async () => {
    const user = userEvent.setup();
    servidorDueno({ 'POST /plataforma/distribuidoras': () => errorApi(400, 'DATOS_INVALIDOS', 'Ya existe un usuario con el email x@y.com: cada cuenta pertenece a una sola distribuidora.') });
    renderizar('/distribuidoras');
    await user.click(await screen.findByRole('button', { name: 'Nueva distribuidora' }));
    const alta = await screen.findByRole('dialog', { name: 'Nueva distribuidora' });
    await user.type(within(alta).getByLabelText('Nombre comercial'), 'Otra');
    await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Ana Gómez');
    await user.type(within(alta).getByLabelText('Email'), 'x@y.com');
    await user.click(within(alta).getByRole('button', { name: 'Crear distribuidora' }));
    expect(await within(alta).findByText(/Ya existe un usuario con el email/)).toBeInTheDocument();
  });
});

describe('ficha de la distribuidora', () => {
  it('muestra suscripción, cumplimiento de pagos y cuotas', async () => {
    servidorDueno({ 'GET /plataforma/distribuidoras/2': () => json(detalle()) });
    renderizar('/distribuidoras/2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Distribuidora Del Sur' })).toBeInTheDocument();
    const cumplimiento = screen.getByRole('region', { name: 'Cumplimiento de pagos' });
    expect(within(cumplimiento).getByText('50 %')).toBeInTheDocument();
    expect(within(cumplimiento).getByText(/hasta 35 días de atraso/)).toBeInTheDocument();
    const cuotas = screen.getByRole('region', { name: 'Cuotas del servicio' });
    expect(within(cuotas).getByText('Vencida el 10/08/2026 · 56 días de atraso')).toBeInTheDocument();
    expect(within(cuotas).getByText(/Pagada el 08\/07\/2026 · Transferencia · Op 5521/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suspender servicio' })).toBeInTheDocument();
  });

  it('suspender pide el motivo y avisa que se corta el acceso', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({
      'GET /plataforma/distribuidoras/2': () => json(detalle()),
      'POST /plataforma/distribuidoras/2/estado': () => json(DISTRIBUIDORAS[1]),
    });
    renderizar('/distribuidoras/2');
    await user.click(await screen.findByRole('button', { name: 'Suspender servicio' }));
    const modal = await screen.findByRole('dialog', { name: 'Suspender servicio' });
    expect(within(modal).getByText(/pierden el acceso ahora mismo/)).toBeInTheDocument();
    const campo = within(modal).getByLabelText('Motivo');
    expect(campo).toHaveValue('Falta de pago de la cuota del servicio'); // sugerido porque debe plata
    await user.clear(campo);
    await user.click(within(modal).getByRole('button', { name: 'Suspender servicio' }));
    expect(await within(modal).findByText(/Indicá el motivo/)).toBeInTheDocument();
    await user.type(campo, 'Dos cuotas vencidas');
    await user.click(within(modal).getByRole('button', { name: 'Suspender servicio' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/plataforma/distribuidoras/2/estado')?.cuerpo).toEqual({ estado: 'suspendida', motivo: 'Dos cuotas vencidas' }));
  });

  it('una distribuidora suspendida muestra el motivo y se puede reactivar sin pedir motivo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({
      'GET /plataforma/distribuidoras/2': () => json(detalle({ estado: 'suspendida', estadoMotivo: 'Falta de pago', estadoCambiadoEn: '2026-10-01T15:00:00.000Z' })),
      'POST /plataforma/distribuidoras/2/estado': () => json(DISTRIBUIDORAS[1]),
    });
    renderizar('/distribuidoras/2');
    expect(await screen.findByText(/Nadie de esta distribuidora puede ingresar/)).toBeInTheDocument();
    expect(screen.getByText(/Falta de pago/, { selector: 'div' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reactivar servicio' }));
    const modal = await screen.findByRole('dialog', { name: 'Reactivar servicio' });
    expect(within(modal).queryByLabelText('Motivo')).not.toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: 'Reactivar servicio' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/plataforma/distribuidoras/2/estado')?.cuerpo).toMatchObject({ estado: 'activa' }));
  });

  it('registra el pago de una cuota', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({
      'GET /plataforma/distribuidoras/2': () => json(detalle()),
      'POST /plataforma/cobros/9/pagar': () => json(cobro({ id: 9, estado: 'pagado' })),
    });
    renderizar('/distribuidoras/2');
    await user.click(await screen.findByRole('button', { name: 'Registrar el pago de Distribuidora Del Sur agosto 2026' }));
    const modal = await screen.findByRole('dialog', { name: 'Registrar pago' });
    await user.selectOptions(within(modal).getByLabelText('Medio de pago'), 'Efectivo');
    await user.type(within(modal).getByLabelText('Referencia'), 'Recibo 12');
    await user.click(within(modal).getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/plataforma/cobros/9/pagar')?.cuerpo).toEqual({ medio: 'efectivo', referencia: 'Recibo 12' }));
  });

  it('anular una cuota exige el motivo', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({
      'GET /plataforma/distribuidoras/2': () => json(detalle()),
      'POST /plataforma/cobros/9/anular': () => json(cobro({ id: 9, estado: 'anulado', anuladoMotivo: 'Bonificación' })),
    });
    renderizar('/distribuidoras/2');
    await user.click(await screen.findByRole('button', { name: 'Anular la cuota de Distribuidora Del Sur agosto 2026' }));
    const modal = await screen.findByRole('dialog', { name: 'Anular cuota' });
    await user.click(within(modal).getByRole('button', { name: 'Anular cuota' }));
    expect(await within(modal).findByText('Contanos por qué se anula la cuota')).toBeInTheDocument();
    await user.type(within(modal).getByLabelText('Motivo'), 'Bonificación');
    await user.click(within(modal).getByRole('button', { name: 'Anular cuota' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/plataforma/cobros/9/anular')?.cuerpo).toEqual({ motivo: 'Bonificación' }));
  });

  it('restablece la contraseña del administrador y la muestra una vez', async () => {
    const user = userEvent.setup();
    servidorDueno({
      'GET /plataforma/distribuidoras/2': () => json(detalle()),
      'POST /plataforma/distribuidoras/2/restablecer-admin': () => json({ email: 'carolina@delsur.example.com', passwordTemporal: 'Qw3rTy9uIo8p' }),
    });
    renderizar('/distribuidoras/2');
    await user.click(await screen.findByRole('button', { name: 'Restablecer contraseña del administrador' }));
    await user.click(await screen.findByRole('button', { name: 'Generar contraseña temporal' }));
    const temporal = await screen.findByRole('dialog', { name: 'Contraseña temporal' });
    expect(within(temporal).getByText('Qw3rTy9uIo8p')).toBeInTheDocument();
  });
});

describe('cobros del servicio y planes', () => {
  it('lista las cuotas de todas las distribuidoras y filtra por estado', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno();
    renderizar('/cobros-servicio');
    expect(await screen.findByText('Distribuidora Del Sur · octubre 2026')).toBeInTheDocument();
    expect(within(screen.getAllByRole('list')[0]!.closest('main') as HTMLElement).getAllByText('Vencida').length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByLabelText('Estado de la cuota'), 'Vencida');
    await waitFor(() => expect(llamadas.filter((l) => l.ruta === '/plataforma/cobros').at(-1)?.consulta).toMatchObject({ estado: 'vencido', pagina: '1' }));
  });

  it('crea un plan', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidorDueno({ 'POST /plataforma/planes': () => json(PLANES[0], 201) });
    renderizar('/planes');
    expect(await screen.findByText('Hasta 80 comercios')).toBeInTheDocument();
    expect(screen.getByText('Dado de baja')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nuevo plan' }));
    const modal = await screen.findByRole('dialog', { name: 'Nuevo plan' });
    await user.click(within(modal).getByRole('button', { name: 'Guardar plan' }));
    expect(await within(modal).findByText('Escribí el nombre del plan')).toBeInTheDocument();
    await user.type(within(modal).getByLabelText('Nombre'), 'Premium');
    await user.type(within(modal).getByLabelText('Precio mensual'), '90000');
    await user.click(within(modal).getByRole('button', { name: 'Guardar plan' }));
    await waitFor(() => expect(ultima(llamadas, 'POST', '/plataforma/planes')?.cuerpo).toEqual({ nombre: 'Premium', descripcion: null, precioMensual: '90000.00', activo: true }));
  });
});

describe('lo que ve la distribuidora', () => {
  const base = { ...rutasConSesion(PERFIL_ADMIN), 'GET /stock/alertas': () => json({ datos: [], total: 0 }), 'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }), 'GET /notificaciones/contador': () => json({ noLeidas: 0 }) };

  it('con cuotas vencidas, el administrador ve el aviso en el Resumen (no en cada pantalla) y el detalle en Mi suscripción', async () => {
    instalarServidorFalso({ ...base, 'GET /suscripcion': () => json(SUSCRIPCION_EN_MORA), 'GET /usuarios': () => json({ datos: [], total: 0, pagina: 1, limite: 20 }) });
    renderizar('/usuarios');
    expect(await screen.findByRole('heading', { level: 1, name: 'Usuarios' })).toBeInTheDocument();
    expect(screen.queryByText(/Tenés 1 cuota vencida del servicio/)).not.toBeInTheDocument();
  });

  it('el aviso de cuotas vencidas está en el Resumen, con el enlace a Mi suscripción', async () => {
    instalarServidorFalso({ ...base, 'GET /suscripcion': () => json(SUSCRIPCION_EN_MORA) });
    renderizar('/');
    expect(await screen.findByText(/Tenés 1 cuota vencida del servicio/)).toBeInTheDocument();
    const { default: userEvent2 } = await import('@testing-library/user-event');
    await userEvent2.setup().click(screen.getByRole('link', { name: 'Ver mi suscripción →' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi suscripción' })).toBeInTheDocument();
    expect(screen.getByText(/regularizá el pago con SurtidoAPP/)).toBeInTheDocument();
    expect(screen.getByText('Estándar')).toBeInTheDocument();
    // En la propia página de suscripción no se repite el aviso del menú.
    expect(screen.queryByText(/Tenés 1 cuota vencida del servicio/)).not.toBeInTheDocument();
  });

  it('al día: sin aviso', async () => {
    instalarServidorFalso({ ...base, 'GET /suscripcion': () => json(SUSCRIPCION_AL_DIA) });
    renderizar('/suscripcion');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi suscripción' })).toBeInTheDocument();
    expect(await screen.findByText('Próximo vencimiento')).toBeInTheDocument();
    expect(screen.queryByText(/cuota vencida/)).not.toBeInTheDocument();
  });

  it('si el servicio se suspende con la sesión abierta, vuelve al ingreso explicando el motivo', async () => {
    instalarServidorFalso({
      ...base,
      'GET /suscripcion': () => json(SUSCRIPCION_AL_DIA),
      'GET /reportes/resumen': () => errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.'),
      'GET /cobranzas/resumen': () => errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.'),
      'GET /pedidos': () => errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.'),
    });
    renderizar('/');
    expect(await screen.findByRole('button', { name: /Ingresar/ })).toBeInTheDocument();
    expect(screen.getByText(/El servicio de tu distribuidora está suspendido/)).toBeInTheDocument();
  });
});

describe('acceso con el servicio suspendido', () => {
  it('al abrir la app con la distribuidora suspendida, el ingreso explica el motivo', async () => {
    instalarServidorFalso({ 'POST /auth/refresh': () => errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.') });
    renderizar('/');
    expect(await screen.findByRole('button', { name: /Ingresar/ })).toBeInTheDocument();
    expect(screen.getByText('El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.')).toBeInTheDocument();
  });

  it('con la sesión abierta, al cortarse la conexión en tiempo real por la suspensión, vuelve al ingreso con el motivo', async () => {
    let renovaciones = 0;
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'POST /auth/refresh': () => {
        renovaciones += 1;
        return renovaciones === 1 ? json({ accessToken: 'token-1', tipo: 'Bearer', expiraEnSegundos: 900, usuario: PERFIL_ADMIN }) : errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.');
      },
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
      'GET /notificaciones/contador': () => json({ noLeidas: 0 }),
      'GET /suscripcion': () => json(SUSCRIPCION_AL_DIA),
      'GET /usuarios': () => json({ datos: [], total: 0, pagina: 1, limite: 20 }),
    });
    renderizar('/usuarios');
    await screen.findByRole('heading', { level: 1, name: 'Usuarios' });
    await waitFor(() => expect(ultimoSocket()).toBeDefined());
    act(() => ultimoSocket()!.recibir('disconnect', 'io server disconnect'));
    expect(await screen.findByRole('button', { name: /Ingresar/ })).toBeInTheDocument();
    expect(screen.getByText('El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.')).toBeInTheDocument();
  });

  it('al intentar ingresar con el servicio suspendido, se muestra el motivo', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      'POST /auth/refresh': () => errorApi(401, 'SESION_INVALIDA'),
      'POST /auth/login': () => errorApi(403, 'DISTRIBUIDORA_SIN_SERVICIO', 'El servicio de tu distribuidora está suspendido. Comunicate con SurtidoAPP.'),
    });
    renderizar('/login');
    await user.type(await screen.findByLabelText('Email'), 'carolina@delsur.example.com');
    await user.type(screen.getByLabelText('Contraseña'), 'DelSur2026Carolina');
    await user.click(screen.getByRole('button', { name: /Ingresar/ }));
    expect(await screen.findByText(/El servicio de tu distribuidora está suspendido/)).toBeInTheDocument();
  });
});

describe('conexión de la facturación con ARCA (delegación)', () => {
  const estado = (extra: Partial<EstadoFacturacion['delegacion']> = {}): EstadoFacturacion => ({
    delegacion: { modo: 'real', proveedor: { cuit: '20111111112', nombre: 'surtidoapp-homo', venceEn: '2027-10-06' }, verificadaEn: null, ...extra },
    configuracion: { razonSocial: 'Del Sur Distribuciones S.R.L.', nombre: 'Distribuidora Del Sur', cuit: '30-71500000-4', condicionIva: 'responsable_inscripto', domicilio: 'Av. San Martín 850', inicioActividades: null, puntoVenta: 1, ambienteArca: 'homologacion' },
    faltantes: [],
    arca: { modo: 'real', ambiente: 'homologacion', servidores: { app: 'OK', db: 'OK', auth: 'OK' }, error: null },
  });
  const base = { ...rutasConSesion(PERFIL_ADMIN), 'GET /stock/alertas': () => json({ datos: [], total: 0 }), 'GET /notificaciones/contador': () => json({ noLeidas: 0 }), 'GET /suscripcion': () => json(SUSCRIPCION_AL_DIA), 'GET /facturacion/pendientes': () => json({ datos: [], total: 0, pagina: 1, limite: 12 }) };

  it('explica cómo delegar el servicio en ARCA y verifica la conexión', async () => {
    const user = userEvent.setup();
    let verificada: string | null = null;
    const { llamadas } = instalarServidorFalso({
      ...base,
      'GET /facturacion/estado': () => json(estado({ verificadaEn: verificada })),
      'POST /facturacion/verificar-delegacion': () => {
        verificada = '2026-10-06T12:00:00.000Z';
        return json({ ok: true, modo: 'real', mensaje: 'Conexión correcta: SurtidoAPP puede facturar por tu distribuidora.', puntosDeVenta: [1] });
      },
    });
    renderizar('/facturacion');
    const tarjeta = await screen.findByRole('region', { name: 'Delegación en ARCA' });
    expect(within(tarjeta).getByText('Sin verificar')).toBeInTheDocument();
    expect(within(tarjeta).getByText('surtidoapp-homo')).toBeInTheDocument();
    expect(within(tarjeta).getByText('20111111112')).toBeInTheDocument();
    await user.click(within(tarjeta).getByRole('button', { name: 'Verificar conexión' }));
    expect(await within(tarjeta).findByText(/Conexión correcta/)).toBeInTheDocument();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/facturacion/verificar-delegacion')).toBe(true);
    expect(await within(tarjeta).findByText('Conexión verificada el 06/10/2026')).toBeInTheDocument();
  });

  it('si ARCA rechaza la conexión, muestra el motivo', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...base,
      'GET /facturacion/estado': () => json(estado()),
      'POST /facturacion/verificar-delegacion': () => json({ ok: false, modo: 'real', mensaje: 'ARCA no aceptó la conexión: sin relación. Revisá que hayas delegado el servicio.', puntosDeVenta: [] }),
    });
    renderizar('/facturacion');
    await user.click(await screen.findByRole('button', { name: 'Verificar conexión' }));
    expect(await screen.findByText(/ARCA no aceptó la conexión/)).toBeInTheDocument();
  });

  it('en modo simulado no hay nada que delegar', async () => {
    instalarServidorFalso({
      ...base,
      'GET /facturacion/estado': () => json({ ...estado({ modo: 'simulado', proveedor: null }), arca: { modo: 'simulado', ambiente: 'simulado', servidores: null, error: null } }),
    });
    renderizar('/facturacion');
    expect(await screen.findByText('ARCA simulado')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Delegación en ARCA' })).not.toBeInTheDocument();
  });
});
