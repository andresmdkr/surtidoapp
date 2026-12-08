import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { COMERCIOS, USUARIOS, usuario } from './datos';
import { renderizar } from './renderizar';
import { errorApi, instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_VENDEDOR, rutasConSesion, type LlamadaRegistrada } from './servidor-falso';

const pagina = <T,>(datos: T[], total = datos.length): Pagina<T> => ({ datos, total, pagina: 1, limite: 20 });

function servidor(extra: Parameters<typeof instalarServidorFalso>[0] = {}) {
  return instalarServidorFalso({
    ...rutasConSesion(PERFIL_ADMIN),
    'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    'GET /usuarios': () => json(pagina(USUARIOS)),
    ...extra,
  });
}
const ultimaConsulta = (llamadas: LlamadaRegistrada[], ruta: string): Record<string, string> | undefined =>
  llamadas.filter((l) => l.metodo === 'GET' && l.ruta === ruta).at(-1)?.consulta;
const tablaCargada = async (): Promise<HTMLElement> => {
  const tabla = await screen.findByRole('table', { name: 'Usuarios' });
  await within(tabla).findByText('Lucía Fernández');
  return tabla;
};

describe('usuarios', () => {
  it('solo el administrador accede a la sección (aparece en el menú)', async () => {
    instalarServidorFalso({ ...rutasConSesion(PERFIL_VENDEDOR), 'GET /stock/alertas': () => json({ datos: [], total: 0 }) });
    const { unmount } = renderizar('/usuarios');
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta sección' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usuarios' })).not.toBeInTheDocument();
    unmount();

    servidor();
    renderizar('/usuarios');
    expect(await screen.findByRole('heading', { level: 1, name: 'Usuarios' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Usuarios' })).toBeInTheDocument();
  });

  it('lista rol, comercio, estado, contraseña temporal y último ingreso', async () => {
    servidor();
    renderizar('/usuarios');
    const tabla = await tablaCargada();
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas).toHaveLength(4);

    const admin = within(filas[0]!);
    expect(admin.getByText('Martín Rojas (vos)')).toBeInTheDocument();
    expect(admin.getByText('Administrador')).toBeInTheDocument();
    expect(admin.getByText('05/10/2026 12:00')).toBeInTheDocument();

    const nuevo = within(filas[2]!);
    expect(nuevo.getByText('Kiosco Don Pepe')).toBeInTheDocument();
    expect(nuevo.getByText('Contraseña temporal')).toBeInTheDocument();
    expect(nuevo.getByText('Nunca ingresó')).toBeInTheDocument();
    expect(within(filas[3]!).getByText('Inactivo')).toBeInTheDocument();
    expect(screen.getByText(/4 usuarios\./)).toBeInTheDocument();
  });

  it('filtra por texto, rol y estado', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor();
    renderizar('/usuarios');
    await tablaCargada();
    await user.type(screen.getByLabelText('Buscar usuario'), 'ferreyra');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/usuarios')?.buscar).toBe('ferreyra'));
    await user.selectOptions(screen.getByLabelText('Rol'), 'Comercio');
    await user.selectOptions(screen.getByLabelText('Estado'), 'Inactivos');
    await waitFor(() => expect(ultimaConsulta(llamadas, '/usuarios')).toMatchObject({ buscar: 'ferreyra', rol: 'comercio', activo: 'false', pagina: '1' }));
  });

  it('no deja desactivar al propio usuario, pero sí a los demás', async () => {
    const user = userEvent.setup();
    const { llamadas } = servidor({ 'PATCH /usuarios/2': () => json(usuario({ id: 2, activo: false })) });
    renderizar('/usuarios');
    await tablaCargada();
    expect(screen.getByRole('button', { name: 'Desactivar a Martín Rojas' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Desactivar a Lucía Fernández' }));
    await waitFor(() => expect(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo).toEqual({ activo: false }));
  });

  it('muestra el error del servidor al desactivar si corresponde', async () => {
    const user = userEvent.setup();
    servidor({ 'PATCH /usuarios/2': () => errorApi(409, 'OPERACION_NO_PERMITIDA', 'La distribuidora tiene que conservar al menos un administrador activo') });
    renderizar('/usuarios');
    await tablaCargada();
    await user.click(screen.getByRole('button', { name: 'Desactivar a Lucía Fernández' }));
    expect(await screen.findByText(/conservar al menos un administrador activo/)).toBeInTheDocument();
  });

  describe('alta de usuarios', () => {
    it('crea un usuario interno (vendedor) y muestra su contraseña temporal', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor({
        'POST /usuarios': () => json({ usuario: usuario({ id: 50, nombre: 'Pablo Ruiz', email: 'pablo@marquez.test', rol: 'repartidor' }), passwordTemporal: 'Xk4pR8vNq2Ty' }, 201),
      });
      renderizar('/usuarios');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
      const alta = await screen.findByRole('dialog', { name: 'Nuevo usuario' });
      await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Pablo Ruiz');
      await user.type(within(alta).getByLabelText('Email'), 'pablo@marquez.test');
      await user.selectOptions(within(alta).getByLabelText('Rol'), 'Repartidor');
      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));

      const temporal = await screen.findByRole('dialog', { name: 'Contraseña temporal' });
      expect(within(temporal).getByText('Xk4pR8vNq2Ty')).toBeInTheDocument();
      expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/usuarios')?.cuerpo).toEqual({ nombre: 'Pablo Ruiz', email: 'pablo@marquez.test', rol: 'repartidor', comercioId: null, comisionPorcentaje: null });
    });

    it('para el rol comercio hay que buscar y elegir el comercio', async () => {
      const user = userEvent.setup();
      const { llamadas } = servidor({
        'GET /comercios': () => json(pagina(COMERCIOS)),
        'POST /usuarios': () => json({ usuario: usuario({ id: 51, rol: 'comercio' }), passwordTemporal: 'Qw3rTy9uIo8p' }, 201),
      });
      renderizar('/usuarios');
      await tablaCargada();
      await user.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
      const alta = await screen.findByRole('dialog', { name: 'Nuevo usuario' });
      await user.type(within(alta).getByLabelText('Nombre y apellido'), 'Rosa Gómez');
      await user.type(within(alta).getByLabelText('Email'), 'rosa@example.com');
      await user.selectOptions(within(alta).getByLabelText('Rol'), 'Comercio');

      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));
      expect(await within(alta).findByText('Elegí el comercio al que pertenece')).toBeInTheDocument();

      await user.type(within(alta).getByLabelText('Comercio'), 'pinos');
      await waitFor(() => expect(ultimaConsulta(llamadas, '/comercios')).toMatchObject({ buscar: 'pinos', limite: '8' }));
      await user.click(await within(alta).findByRole('button', { name: /Almacén Los Pinos/ }));
      expect(within(alta).getByText('Almacén Los Pinos')).toBeInTheDocument();
      await user.click(within(alta).getByRole('button', { name: 'Crear usuario' }));
      await screen.findByRole('dialog', { name: 'Contraseña temporal' });
      expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/usuarios')?.cuerpo).toMatchObject({ rol: 'comercio', comercioId: 2 });
    });
  });
});
