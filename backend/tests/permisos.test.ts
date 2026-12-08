import { describe, expect, it } from 'vitest';
import { generarPasswordTemporal, hashearPassword, verificarPassword } from '../src/seguridad/contrasenas.js';
import { PERMISOS, permisosDe, ROLES, tienePermiso } from '../src/seguridad/permisos.js';
import { generarTokenOpaco, hashearToken } from '../src/seguridad/tokens.js';

describe('matriz de permisos', () => {
  it('el administrador tiene todos los permisos', () => {
    for (const p of PERMISOS.filter((x) => x !== 'plataforma:gestionar')) expect(tienePermiso('admin', p)).toBe(true);
    expect(tienePermiso('admin', 'plataforma:gestionar')).toBe(false);
  });

  it('solo el administrador gestiona usuarios, precios, comercios y zonas', () => {
    for (const rol of ROLES.filter((r) => r !== 'admin')) {
      for (const p of ['usuarios:gestionar', 'productos:gestionar', 'comercios:gestionar', 'zonas:gestionar'] as const) {
        expect(tienePermiso(rol, p), `${rol} no debería tener ${p}`).toBe(false);
      }
    }
  });

  it('el stock lo gestionan el administrador y el depósito; la facturación, el administrador y el administrativo', () => {
    expect(ROLES.filter((r) => tienePermiso(r, 'stock:gestionar'))).toEqual(['admin', 'deposito']);
    expect(ROLES.filter((r) => tienePermiso(r, 'facturas:emitir'))).toEqual(['admin', 'administrativo']);
  });

  it('el administrativo cobra y factura pero no gestiona pedidos ni stock', () => {
    for (const p of ['pagos:registrar', 'pagos:anular', 'cuenta:ver_todas', 'facturas:emitir', 'reportes:ver'] as const) expect(tienePermiso('administrativo', p)).toBe(true);
    for (const p of ['pedidos:gestionar', 'pedidos:entregar', 'stock:gestionar', 'productos:gestionar'] as const) expect(tienePermiso('administrativo', p), p).toBe(false);
  });

  it('el depósito prepara pedidos y controla stock, pero no confirma ni cancela, ni ve cuentas, pagos o facturas', () => {
    for (const p of ['pedidos:preparar', 'stock:gestionar', 'pedidos:ver_todos'] as const) expect(tienePermiso('deposito', p)).toBe(true);
    for (const p of ['pedidos:gestionar', 'cuenta:ver_todas', 'pagos:registrar', 'facturas:ver_todas', 'reportes:ver', 'pedidos:entregar'] as const) expect(tienePermiso('deposito', p), p).toBe(false);
  });

  it('el vendedor puede registrar cobros pero no anularlos', () => {
    expect(tienePermiso('vendedor', 'pagos:registrar')).toBe(true);
    expect(tienePermiso('vendedor', 'pagos:anular')).toBe(false);
  });

  it('el comercio solo ve y hace lo suyo', () => {
    expect(permisosDe('comercio')).toEqual(
      expect.arrayContaining(['pedidos:crear', 'pedidos:ver_propios', 'cuenta:ver_propia', 'facturas:ver_propias']),
    );
    for (const p of ['pedidos:ver_todos', 'pedidos:gestionar', 'cuenta:ver_todas', 'reportes:ver', 'pagos:registrar'] as const) {
      expect(tienePermiso('comercio', p)).toBe(false);
    }
  });

  it('el repartidor entrega y cobra, pero no gestiona pedidos', () => {
    expect(tienePermiso('repartidor', 'pedidos:entregar')).toBe(true);
    expect(tienePermiso('repartidor', 'pagos:registrar')).toBe(true);
    expect(tienePermiso('repartidor', 'pedidos:gestionar')).toBe(false);
  });

  it('todo permiso asignado a un rol existe en la lista de permisos', () => {
    for (const rol of ROLES) for (const p of permisosDe(rol)) expect(PERMISOS).toContain(p);
  });
});

describe('contraseñas y tokens', () => {
  it('el hash no contiene la contraseña, es distinto cada vez y se verifica', async () => {
    const a = await hashearPassword('MiClave2026');
    const b = await hashearPassword('MiClave2026');
    expect(a).not.toContain('MiClave2026');
    expect(a).not.toBe(b);
    expect(a.startsWith('$argon2id$')).toBe(true);
    expect(await verificarPassword(a, 'MiClave2026')).toBe(true);
    expect(await verificarPassword(a, 'miclave2026')).toBe(false);
    expect(await verificarPassword('no-es-un-hash', 'MiClave2026')).toBe(false);
  });

  it('las contraseñas temporales cumplen la política, no se repiten y son legibles', () => {
    const vistas = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generarPasswordTemporal();
      expect(p).toMatch(/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{12}$/);
      expect(p).not.toMatch(/[0O1lI]/);
      vistas.add(p);
    }
    expect(vistas.size).toBe(200);
  });

  it('los tokens opacos son largos, únicos y su hash es determinístico', () => {
    const a = generarTokenOpaco();
    expect(a.length).toBeGreaterThanOrEqual(60);
    expect(a).not.toBe(generarTokenOpaco());
    expect(hashearToken(a)).toBe(hashearToken(a));
    expect(hashearToken(a)).not.toContain(a);
    expect(hashearToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('quién confirma un pedido', () => {
  it('confirman el administrador, el vendedor, el administrativo y el depósito; autorizan excepciones de crédito solo el administrador y el administrativo', () => {
    expect(ROLES.filter((r) => tienePermiso(r, 'pedidos:confirmar'))).toEqual(['admin', 'administrativo', 'vendedor', 'deposito']);
    expect(ROLES.filter((r) => tienePermiso(r, 'pedidos:autorizar'))).toEqual(['admin', 'administrativo']);
    expect(ROLES.filter((r) => tienePermiso(r, 'pedidos:gestionar'))).toEqual(['admin', 'vendedor']);
  });
});
