import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Pagina } from '../src/api/comun';
import { hoyArgentina } from '../src/paginas/pedidos/HojaDeReparto';
import { numeroWhatsapp, urlMapa, urlTelefono, urlWhatsapp } from '../src/utilidades/contacto';
import { pedidoResumen } from './datos-pedidos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, PERFIL_REPARTIDOR, rutasConSesion } from './servidor-falso';

const pagina = <T,>(datos: T[]): Pagina<T> => ({ datos, total: datos.length, pagina: 1, limite: 100 });

describe('enlaces de contacto', () => {
  it('la dirección abre Google Maps', () => {
    expect(urlMapa('Mitre 450, San Juan')).toBe('https://www.google.com/maps/search/?api=1&query=Mitre%20450%2C%20San%20Juan');
  });

  it('el teléfono arma el número de WhatsApp de Argentina con los formatos habituales', () => {
    expect(numeroWhatsapp('264 4000-000')).toBe('5492644000000');
    expect(numeroWhatsapp('0264 4000-000')).toBe('5492644000000');
    expect(numeroWhatsapp('0264 15 400-0000')).toBe('5492644000000');
    expect(numeroWhatsapp('+54 9 264 400-0000')).toBe('5492644000000');
    expect(numeroWhatsapp('+54 264 400-0000')).toBe('5492644000000');
    expect(numeroWhatsapp('4000')).toBeNull();
    expect(urlWhatsapp('264 4000-000')).toBe('https://wa.me/5492644000000');
    expect(urlWhatsapp('123')).toBeNull();
    expect(urlTelefono('264 4000-000')).toBe('tel:2644000000');
  });
});

describe('fecha de hoy', () => {
  it('es la de Argentina, no la del servidor', () => {
    expect(hoyArgentina(new Date('2026-10-07T02:00:00Z'))).toBe('2026-10-06');
  });
});

describe('pantalla de entregas del repartidor', () => {
  it('muestra sus dos solapas y, en «Para repartir», cada pedido con la dirección (mapa) y el teléfono (WhatsApp)', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_REPARTIDOR),
      'GET /pedidos': (_c, _h, consulta) => json(pagina(consulta.get('estado') === 'preparado' ? [pedidoResumen({ id: 7, numero: 1600, estado: 'preparado' })] : [])),
      'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 1 }),
      'GET /config/mapas': () => json({ claveGoogleMaps: null }),
      'GET /reparto/dia': () =>
        json({
          fecha: '2026-10-07',
          salida: null,
          iniciado: false,
          paradas: [{ pedidoId: 7, numero: 1600, estado: 'preparado', total: '5840.00', fechaEntrega: '2026-10-07', orden: null, salioAReparto: false, comercio: { id: 5, nombre: 'Kiosco Don Pepe', direccion: 'Mitre 450, San Juan', telefono: '264 4000-000', zona: 'Capital · Centro', ubicacion: null } }],
        }),
    });
    renderizar('/pedidos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Entregas' })).toBeInTheDocument();
    // La dirección es un enlace que abre Google Maps.
    expect(await screen.findByText('Mitre 450, San Juan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Escribir por WhatsApp al 264 4000-000' })).toHaveAttribute('href', 'https://wa.me/5492644000000');
    expect(screen.getByRole('link', { name: 'Llamar al 264 4000-000' })).toHaveAttribute('href', 'tel:2644000000');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Para repartir', 'Entregados']);
    expect(screen.queryByRole('tab', { name: 'Confirmados' })).not.toBeInTheDocument();
  });

});

describe('gestión de pedidos', () => {
  it('el administrador sigue viendo la bandeja de gestión completa', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /pedidos': () => json(pagina([])),
      'GET /pedidos/contadores': () => json({ pendiente: 0, revisar: 0, confirmado: 0, preparado: 0 }),
      'GET /zonas': () => json([]),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
    });
    renderizar('/pedidos');
    expect(await screen.findByRole('tab', { name: /Por confirmar/ })).toBeInTheDocument();
  });
});
