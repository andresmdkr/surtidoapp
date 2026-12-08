import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IlustracionDeProducto, ImagenDeProducto } from '../src/componentes/IlustracionDeProducto';
import { colorDe, medidaDe, PALETA, primeraPalabra, tipoDeEnvase } from '../src/utilidades/envase';

describe('tipoDeEnvase', () => {
  it('usa lo que dice el nombre: lata o brik', () => {
    expect(tipoDeEnvase('Cerveza Quilmes Clásica lata 473 ml')).toBe('lata');
    expect(tipoDeEnvase('Vino Toro tinto 1 L (brik)')).toBe('carton');
  });

  it('si el nombre no lo dice, decide por la medida', () => {
    expect(tipoDeEnvase('Coca-Cola 2,25 L')).toBe('botella');
    expect(tipoDeEnvase('Fernet Branca 750 ml')).toBe('botella');
    expect(tipoDeEnvase('Yerba mate Playadito 1 kg')).toBe('paquete');
    expect(tipoDeEnvase('Galletitas Oreo 117 g')).toBe('paquete');
  });

  it('lo que no tiene medida (o viene por unidades) es una caja', () => {
    expect(tipoDeEnvase('Alfajor Guaymallén x 24')).toBe('caja');
    expect(tipoDeEnvase('Mate cocido La Virginia x 25 saquitos')).toBe('caja');
    expect(tipoDeEnvase('Encendedores')).toBe('caja');
  });

  it('no se confunde con palabras que contienen «lata» ni con «x 24 latas»', () => {
    expect(tipoDeEnvase('Chocolatada Cindor 1 L')).toBe('botella');
    expect(tipoDeEnvase('Atún La Campagnola x 24 latas')).toBe('lata');
  });
});

describe('medidaDe', () => {
  it('devuelve la medida tal como está escrita en el nombre', () => {
    expect(medidaDe('Coca-Cola 2,25 L')).toBe('2,25 L');
    expect(medidaDe('Galletitas Traviata 303 g')).toBe('303 g');
    expect(medidaDe('Alfajor Jorgito triple x 24')).toBe('x 24');
    expect(medidaDe('Gomitas Mogul 80 g x 20')).toBe('80 g');
  });

  it('sin medida, devuelve texto vacío', () => {
    expect(medidaDe('Encendedores')).toBe('');
  });
});

describe('colorDe y primeraPalabra', () => {
  it('el mismo nombre da siempre el mismo color de la paleta', () => {
    expect(colorDe('Coca-Cola 2,25 L')).toBe(colorDe('Coca-Cola 2,25 L'));
    expect(PALETA).toContain(colorDe('Azúcar Ledesma 1 kg'));
    expect(PALETA).toContain(colorDe(''));
  });

  it('la etiqueta lleva la primera palabra del nombre', () => {
    expect(primeraPalabra('Yerba mate Playadito 1 kg')).toBe('Yerba');
    expect(primeraPalabra('  7Up 2,25 L')).toBe('7Up');
  });
});

describe('IlustracionDeProducto', () => {
  it('dibuja un SVG decorativo; con texto escribe la primera palabra y la medida', () => {
    const { container } = render(<IlustracionDeProducto nombre="Aceite de girasol Cocinero 900 ml" conTexto />);
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    const textos = [...container.querySelectorAll('text')].map((t) => t.textContent);
    expect(textos).toEqual(['Aceite', '900 ml']);
  });

  it('en chico no escribe nada', () => {
    const { container } = render(<IlustracionDeProducto nombre="Aceite de girasol Cocinero 900 ml" />);
    expect(container.querySelectorAll('text')).toHaveLength(0);
  });
});

describe('ImagenDeProducto', () => {
  it('muestra la foto si el producto tiene; si no, la ilustración', () => {
    const conFoto = render(<ImagenDeProducto url="/uploads/productos/a.jpg" nombre="Sprite 2,25 L" />);
    expect(conFoto.container.querySelector('img')).toHaveAttribute('src', '/uploads/productos/a.jpg');
    expect(conFoto.container.querySelector('svg')).not.toBeInTheDocument();
    conFoto.unmount();

    const sinFoto = render(<ImagenDeProducto url={null} nombre="Sprite 2,25 L" />);
    expect(sinFoto.container.querySelector('img')).not.toBeInTheDocument();
    expect(sinFoto.container.querySelector('svg')).toBeInTheDocument();
  });
});
