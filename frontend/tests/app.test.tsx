import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Perfil } from '../src/api/auth';
import { renderizar } from './renderizar';
import {
  errorApi,
  instalarServidorFalso,
  json,
  PERFIL_ADMIN,
  PERFIL_COMERCIO,
  PERFIL_REPARTIDOR,
  rutasConSesion,
  rutasSinSesion,
} from './servidor-falso';

const menu = () => within(screen.getByRole('navigation', { name: 'Principal' }));
const saludo = /Buen(os días|as tardes|as noches), /;

describe('sesión', () => {
  it('sin sesión, cualquier pantalla lleva al login', async () => {
    instalarServidorFalso(rutasSinSesion);
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeInTheDocument();
  });

  it('al abrir la app recupera la sesión con UNA sola renovación (aun bajo StrictMode)', async () => {
    const { llamadas } = instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/');
    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(`${saludo.source}Martín`) })).toBeInTheDocument();
    expect(llamadas.filter((l) => l.ruta === '/auth/refresh')).toHaveLength(1);
  });

  it('inicia sesión con email y contraseña y entra a la aplicación', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/login': () => json({ accessToken: 'token-login' }),
      'GET /auth/me': () => json(PERFIL_ADMIN),
    });
    renderizar('/login');
    await user.type(await screen.findByLabelText('Email'), 'admin@marquez.test');
    await user.type(screen.getByLabelText('Contraseña'), 'Marquez2026!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(`${saludo.source}Martín`) })).toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/auth/login')?.cuerpo).toEqual({ email: 'admin@marquez.test', password: 'Marquez2026!' });
    expect(llamadas.find((l) => l.ruta === '/auth/me')?.autorizacion).toBe('Bearer token-login');
  });

  it('al iniciar sesión se entra siempre por el Resumen, aunque se haya pedido otra pantalla (que quizá el rol no puede ver)', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/login': () => json({ accessToken: 'token-login' }),
      'GET /auth/me': () => json(PERFIL_COMERCIO),
      'GET /pedidos': () => json({ datos: [], total: 0, pagina: 1, limite: 3 }),
    });
    renderizar('/usuarios'); // una pantalla de administración: el comercio no tiene acceso
    await user.type(await screen.findByLabelText('Email'), 'kiosco.don.pepe@example.com');
    await user.type(screen.getByLabelText('Contraseña'), 'Marquez2026!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(`${saludo.source}José`) })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No tenés acceso a esta sección' })).not.toBeInTheDocument();
  });

  it('muestra un error claro con credenciales incorrectas y no entra', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({ ...rutasSinSesion, 'POST /auth/login': () => errorApi(401, 'CREDENCIALES_INVALIDAS') });
    renderizar('/login');
    await user.type(await screen.findByLabelText('Email'), 'admin@marquez.test');
    await user.type(screen.getByLabelText('Contraseña'), 'incorrecta1');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El email o la contraseña no son correctos');
    expect(screen.getByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeInTheDocument();
  });

  it('avisa cuando se hicieron demasiados intentos y pide completar los campos vacíos', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({ ...rutasSinSesion, 'POST /auth/login': () => errorApi(429, 'DEMASIADOS_INTENTOS') });
    renderizar('/login');
    await user.click(await screen.findByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribí tu email y tu contraseña');
    expect(llamadas.some((l) => l.ruta === '/auth/login')).toBe(false);

    await user.type(screen.getByLabelText('Email'), 'a@b.com');
    await user.type(screen.getByLabelText('Contraseña'), 'algo1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('demasiados intentos');
  });

  it('la contraseña se puede mostrar y ocultar', async () => {
    const user = userEvent.setup();
    instalarServidorFalso(rutasSinSesion);
    renderizar('/login');
    const campo = await screen.findByLabelText('Contraseña');
    expect(campo).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(campo).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Ocultar contraseña' }));
    expect(campo).toHaveAttribute('type', 'password');
  });

  it('cierra la sesión en el servidor y vuelve al login', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeInTheDocument();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/auth/logout')).toBe(true);
  });

  it('al cerrar la sesión se borran las conversaciones del asistente guardadas en el dispositivo', async () => {
    const user = userEvent.setup();
    localStorage.setItem('asistente:conversacion:1', JSON.stringify({ id: 0, turnos: [{ tipo: 'pregunta', texto: 'hola' }], borrador: '', esperandoDesde: null, actualizadaEn: Date.now() }));
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/');
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' });
    expect(localStorage.getItem('asistente:conversacion:1')).toBeNull();
  });

  it('con sesión iniciada, el login redirige al inicio', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/login');
    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(saludo.source) })).toBeInTheDocument();
  });
});

describe('menú y permisos por rol', () => {
  it('el administrador ve todas las secciones (el botón de nuevo pedido es solo de los comercios)', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/');
    await screen.findByRole('heading', { level: 1 });
    for (const etiqueta of ['Resumen', 'Pedidos', 'Comercios', 'Catálogo y precios', 'Stock', 'Reparto', 'Cobranzas', 'Facturación', 'Reportes']) {
      expect(menu().getByRole('link', { name: etiqueta })).toBeInTheDocument();
    }
    expect(menu().queryByRole('link', { name: 'Mi cuenta' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nuevo pedido' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configuración' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ayuda' })).toBeInTheDocument();
  });

  it('el comercio ve solo lo suyo, con otros nombres', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_COMERCIO));
    renderizar('/');
    await screen.findByRole('heading', { level: 1 });
    for (const etiqueta of ['Inicio', 'Mis pedidos', 'Catálogo', 'Mi cuenta']) {
      expect(menu().getByRole('link', { name: etiqueta })).toBeInTheDocument();
    }
    for (const etiqueta of ['Comercios', 'Stock', 'Reparto', 'Cobranzas', 'Facturación', 'Reportes']) {
      expect(menu().queryByRole('link', { name: etiqueta })).not.toBeInTheDocument();
    }
    // Contexto: nombre del comercio en la barra lateral, y el botón para armar un pedido.
    expect(screen.getAllByText('Kiosco Don Pepe').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toHaveAttribute('href', '/catalogo');
  });

  it('el repartidor ve reparto y cobranzas pero no stock ni facturación', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_REPARTIDOR));
    renderizar('/');
    await screen.findByRole('heading', { level: 1 });
    expect(menu().getByRole('link', { name: 'Reparto' })).toBeInTheDocument();
    expect(menu().getByRole('link', { name: 'Cobranzas' })).toBeInTheDocument();
    expect(menu().queryByRole('link', { name: 'Stock' })).not.toBeInTheDocument();
    expect(menu().queryByRole('link', { name: 'Facturación' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nuevo pedido' })).not.toBeInTheDocument();
  });

  it('entrar por la URL a una sección sin permiso muestra "sin acceso"', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_COMERCIO));
    renderizar('/stock');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });

  it('una sección exclusiva de otro rol también se bloquea aunque el permiso exista (el admin no ve "Mi cuenta")', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/cuenta');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
  });

  it('las rutas inexistentes muestran el 404 dentro de la aplicación', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/no-existe');
    expect(await screen.findByRole('heading', { name: 'No encontramos esta página' })).toBeInTheDocument();
    expect(menu().getByRole('link', { name: 'Resumen' })).toBeInTheDocument();
  });

  it('marca la sección actual en el menú (aria-current)', async () => {
    instalarServidorFalso(rutasConSesion(PERFIL_ADMIN));
    renderizar('/comercios');
    await screen.findByRole('heading', { level: 1, name: 'Comercios' });
    expect(menu().getByRole('link', { name: 'Comercios' })).toHaveAttribute('aria-current', 'page');
    expect(menu().getByRole('link', { name: 'Resumen' })).not.toHaveAttribute('aria-current');
  });
});

describe('cambio de contraseña obligatorio', () => {
  it('con contraseña temporal, toda pantalla lleva a elegir una propia y después entra a la app', async () => {
    const user = userEvent.setup();
    let perfil: Perfil = { ...PERFIL_COMERCIO, debeCambiarPassword: true };
    const { llamadas } = instalarServidorFalso({
      'POST /auth/refresh': () => json({ accessToken: 't1' }),
      'GET /auth/me': () => json(perfil),
      'POST /auth/cambiar-password': () => {
        perfil = { ...perfil, debeCambiarPassword: false };
        return json({ accessToken: 't2' });
      },
    });
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { name: 'Elegí tu contraseña' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Contraseña actual'), 'Temporal2026');
    await user.type(screen.getByLabelText('Contraseña nueva'), 'MiClaveNueva9');
    await user.type(screen.getByLabelText('Repetí la contraseña nueva'), 'MiClaveNueva9');
    await user.click(screen.getByRole('button', { name: 'Guardar y continuar' }));

    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(saludo.source) })).toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/auth/cambiar-password')?.cuerpo).toEqual({
      passwordActual: 'Temporal2026',
      passwordNueva: 'MiClaveNueva9',
    });
  });

  it('valida la contraseña nueva antes de enviarla', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion({ ...PERFIL_ADMIN, debeCambiarPassword: true }),
    });
    renderizar('/');
    await user.type(await screen.findByLabelText('Contraseña actual'), 'Temporal2026');

    await user.type(screen.getByLabelText('Contraseña nueva'), 'corta1');
    await user.click(screen.getByRole('button', { name: 'Guardar y continuar' }));
    expect(await screen.findByText('Tiene que tener al menos 8 caracteres')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Contraseña nueva'));
    await user.type(screen.getByLabelText('Contraseña nueva'), 'sinnumeros');
    await user.click(screen.getByRole('button', { name: 'Guardar y continuar' }));
    expect(await screen.findByText('Tiene que tener al menos una letra y un número')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Contraseña nueva'));
    await user.type(screen.getByLabelText('Contraseña nueva'), 'ClaveValida77');
    await user.type(screen.getByLabelText('Repetí la contraseña nueva'), 'OtraDistinta77');
    await user.click(screen.getByRole('button', { name: 'Guardar y continuar' }));
    expect(await screen.findByText('Las contraseñas no coinciden')).toBeInTheDocument();

    expect(llamadas.some((l) => l.ruta === '/auth/cambiar-password')).toBe(false);
  });

  it('muestra en el campo correcto cuando la contraseña actual es incorrecta', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...rutasConSesion({ ...PERFIL_ADMIN, debeCambiarPassword: true }),
      'POST /auth/cambiar-password': () => errorApi(400, 'PASSWORD_ACTUAL_INCORRECTA'),
    });
    renderizar('/');
    await user.type(await screen.findByLabelText('Contraseña actual'), 'Equivocada1');
    await user.type(screen.getByLabelText('Contraseña nueva'), 'ClaveValida77');
    await user.type(screen.getByLabelText('Repetí la contraseña nueva'), 'ClaveValida77');
    await user.click(screen.getByRole('button', { name: 'Guardar y continuar' }));
    expect(await screen.findByText('La contraseña actual no es correcta')).toBeInTheDocument();
  });

  it('desde Configuración se puede cambiar la contraseña cuando ya se tiene sesión normal', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'POST /auth/cambiar-password': () => json({ accessToken: 't2' }),
    });
    renderizar('/configuracion');
    expect(await screen.findByRole('heading', { level: 1, name: 'Configuración' })).toBeInTheDocument();
    expect(screen.getByText('admin@marquez.test')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Contraseña actual'), 'Marquez2026!');
    await user.type(screen.getByLabelText('Contraseña nueva'), 'OtraClave2027');
    await user.type(screen.getByLabelText('Repetí la contraseña nueva'), 'OtraClave2027');
    await user.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
    expect(await screen.findByText('Listo, cambiaste tu contraseña.')).toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/auth/cambiar-password')).toBe(true);
  });
});

describe('recuperación de contraseña', () => {
  it('pide el enlace y muestra siempre el mismo mensaje', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/olvide-password': () => json({ mensaje: 'ok' }, 202),
    });
    renderizar('/olvide-password');
    await user.type(await screen.findByLabelText('Email'), 'alguien@example.com');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Si el email está registrado'));
    expect(llamadas.find((l) => l.ruta === '/auth/olvide-password')?.cuerpo).toEqual({ email: 'alguien@example.com' });
  });

  it('restablece la contraseña con el token del enlace', async () => {
    const user = userEvent.setup();
    const { llamadas } = instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/restablecer-password': () => json({ mensaje: 'ok' }),
    });
    renderizar('/restablecer-password?token=abc123def456ghi789jkl012');
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'ClaveRecuperada7');
    await user.type(screen.getByLabelText('Repetí la contraseña'), 'ClaveRecuperada7');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByText('Listo, ya podés ingresar con tu contraseña nueva.')).toBeInTheDocument();
    expect(llamadas.find((l) => l.ruta === '/auth/restablecer-password')?.cuerpo).toEqual({
      token: 'abc123def456ghi789jkl012',
      password: 'ClaveRecuperada7',
    });
  });

  it('avisa cuando el enlace venció y cuando falta el token', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/restablecer-password': () => errorApi(400, 'TOKEN_INVALIDO'),
    });
    const { unmount } = renderizar('/restablecer-password?token=vencido123456789012345');
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'ClaveRecuperada7');
    await user.type(screen.getByLabelText('Repetí la contraseña'), 'ClaveRecuperada7');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El enlace no es válido o ya venció');
    unmount();

    renderizar('/restablecer-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('Falta el código del enlace');
  });
});

describe('sin conexión', () => {
  it('si no hay red al iniciar sesión, lo dice en lugar de fallar en silencio', async () => {
    const user = userEvent.setup();
    instalarServidorFalso({
      ...rutasSinSesion,
      'POST /auth/login': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderizar('/login');
    await user.type(await screen.findByLabelText('Email'), 'a@b.com');
    await user.type(screen.getByLabelText('Contraseña'), 'algo1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor');
  });
});

