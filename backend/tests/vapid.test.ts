import webpush from 'web-push';
import { describe, expect, it } from 'vitest';
import { validarClavesVapid } from '../src/servicios/push.js';

describe('validación de las claves VAPID', () => {
  const par = webpush.generateVAPIDKeys();
  const otro = webpush.generateVAPIDKeys();

  it('un par generado por el sistema es válido', () => {
    expect(validarClavesVapid(par.publicKey, par.privateKey)).toBeNull();
  });

  it('detecta una clave pública cortada o con un carácter cambiado (el navegador la rechaza como «no está en la curva P-256»)', () => {
    expect(validarClavesVapid(par.publicKey.slice(0, -3), par.privateKey)).toContain('(VAPID_PUBLIC_KEY) no es válida');
    const cambiada = `${par.publicKey.slice(0, 40)}${par.publicKey[40] === 'A' ? 'B' : 'A'}${par.publicKey.slice(41)}`;
    expect(validarClavesVapid(cambiada, par.privateKey)).not.toBeNull();
  });

  it('detecta una clave privada incompleta, las dos claves cambiadas de lugar y claves de pares distintos', () => {
    expect(validarClavesVapid(par.publicKey, par.privateKey.slice(0, -2))).toContain('(VAPID_PRIVATE_KEY) no es válida');
    expect(validarClavesVapid(par.privateKey, par.publicKey)).toContain('(VAPID_PUBLIC_KEY) no es válida');
    expect(validarClavesVapid(par.publicKey, otro.privateKey)).toContain('no son un par');
  });
});
