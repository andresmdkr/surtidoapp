import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ZONAS } from './datos';
import { renderizar } from './renderizar';
import { instalarServidorFalso, json, PERFIL_ADMIN, rutasConSesion } from './servidor-falso';

describe('mapa sin la clave de Google', () => {
  it('avisa que falta configurarla y deja trabajar con las listas', async () => {
    instalarServidorFalso({
      ...rutasConSesion(PERFIL_ADMIN),
      'GET /stock/alertas': () => json({ datos: [], total: 0 }),
      'GET /zonas': () => json(ZONAS),
      'GET /config/mapas': () => json({ claveGoogleMaps: null }),
      'GET /comercios/mapa': () => json({ salida: null, comercios: [], sinUbicacion: 0, sinUbicar: [] }),
    });
    renderizar('/comercios?vista=mapa');
    expect(await screen.findByText(/El mapa todavía no está configurado/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Lista' })).toBeInTheDocument();
  });
});
