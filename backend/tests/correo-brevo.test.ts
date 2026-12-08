import { describe, expect, it, vi } from 'vitest';
import { crearCorreoBrevo } from '../src/servicios/correo.js';

const remitente = { email: 'avisos@marquez.test', nombre: 'SurtidoAPP' };
const destino = { email: 'ana@example.com', nombre: 'Ana' };

describe('correo por la API de Brevo', () => {
  it('envía el email de recuperación con la clave, el remitente y el enlace', async () => {
    const llamar = vi.fn().mockResolvedValue(new Response('{"messageId":"x"}', { status: 201 }));
    await crearCorreoBrevo('clave-secreta', remitente, llamar as unknown as typeof fetch).enviarRestablecimientoDePassword(destino, 'https://app.example/restablecer?token=abc');
    expect(llamar).toHaveBeenCalledTimes(1);
    const [url, opciones] = llamar.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(opciones.headers['api-key']).toBe('clave-secreta');
    const cuerpo = JSON.parse(opciones.body);
    expect(cuerpo).toMatchObject({ sender: { email: 'avisos@marquez.test', name: 'SurtidoAPP' }, to: [{ email: 'ana@example.com', name: 'Ana' }], subject: 'Restablecer tu contraseña' });
    expect(cuerpo.htmlContent).toContain('https://app.example/restablecer?token=abc');
    expect(cuerpo.textContent).toContain('https://app.example/restablecer?token=abc');
  });

  it('envía los avisos con su asunto', async () => {
    const llamar = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    await crearCorreoBrevo('k', remitente, llamar as unknown as typeof fetch).enviarAviso(destino, { asunto: 'Pedido confirmado', titulo: 'Confirmamos tu pedido #5', mensaje: null, enlace: null });
    expect(JSON.parse(llamar.mock.calls[0]![1].body).subject).toBe('Pedido confirmado');
  });

  it('si Brevo rechaza el envío, falla con el motivo (y sin mostrar la clave)', async () => {
    const llamar = vi.fn().mockResolvedValue(new Response('{"message":"Sender not valid"}', { status: 400 }));
    const error = await crearCorreoBrevo('clave-secreta', remitente, llamar as unknown as typeof fetch).enviarAviso(destino, { asunto: 'x', titulo: 'x', mensaje: null, enlace: null }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('400');
    expect((error as Error).message).toContain('Sender not valid');
    expect((error as Error).message).not.toContain('clave-secreta');
  });
});
