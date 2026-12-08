import { useEffect, useRef, useState } from 'react';
import { ETIQUETA_ESTADO, type EstadoPedido } from '../api/pedidos';
import { Icono } from './Icono';
import { ImagenDeProducto } from './IlustracionDeProducto';

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

/** Fecha de entrega como "chip" (mes abreviado arriba y día abajo), como en el diseño. */
export function ChipFecha({ fecha }: { fecha: string | null }) {
  if (!fecha) {
    return (
      <span title="Fecha a coordinar" className="flex size-10 flex-col items-center justify-center rounded-[9px] border border-dashed border-borde-2 text-[15px] leading-none text-apagado">
        <span aria-hidden="true">—</span>
        <span className="sr-only">Fecha de entrega a coordinar</span>
      </span>
    );
  }
  const [anio, mes, dia] = fecha.split('-');
  return (
    <span className="flex size-10 flex-col items-center justify-center rounded-[9px] border border-linea-2 leading-none" title={`Entrega el ${dia}/${mes}/${anio}`}>
      <span aria-hidden="true" className="text-[9px] font-semibold tracking-[0.04em] text-apagado">
        {MESES[Number(mes) - 1]}
      </span>
      <span aria-hidden="true" className="mt-0.5 text-[15px] font-semibold">
        {Number(dia)}
      </span>
      <span className="sr-only">Entrega el {`${dia}/${mes}/${anio}`}</span>
    </span>
  );
}

const COLOR_ESTADO: Record<EstadoPedido, string> = {
  pendiente: 'text-aviso',
  revisar: 'text-error',
  confirmado: 'text-acento',
  preparado: 'text-acento',
  entregado: 'text-exito',
  cancelado: 'text-apagado',
};

/** El estado del pedido como texto de color con un punto (no depende solo del color: lleva su nombre). */
export function EstadoPedidoTexto({ estado }: { estado: EstadoPedido }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-semibold ${COLOR_ESTADO[estado]}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {ETIQUETA_ESTADO[estado]}
    </span>
  );
}

interface PropsSelector {
  /** Nombre del producto, para los textos de accesibilidad. */
  nombre: string;
  cantidad: number;
  onCambiar: (cantidad: number) => void;
  maximo?: number;
  compacto?: boolean;
  /** «solido»: azul con letras blancas (sobre la foto); «suave»: fondo celeste con letras azules (en paneles). */
  variante?: 'solido' | 'suave';
  /** Si se pasa, con una sola unidad el botón de la izquierda pasa a ser un tacho que saca el producto del pedido. */
  onQuitar?: () => void;
}

/**
 * Contador de cantidad: un solo bloque con el − a la izquierda, el número en el medio (se puede escribir) y el + a la derecha.
 * El número «salta» al cambiar y el bloque aparece con un pequeño rebote.
 */
export function SelectorCantidad({ nombre, cantidad, onCambiar, maximo = 9999, compacto = false, variante = 'suave', onQuitar }: PropsSelector) {
  // Mientras la persona escribe se muestra lo que tipea; si no, siempre la cantidad real del pedido.
  const [escribiendo, setEscribiendo] = useState<string | null>(null);
  const texto = escribiendo ?? String(cantidad);
  const numero = useRef<HTMLInputElement>(null);
  // Cada vez que cambia la cantidad el número «salta» (se reinicia la animación sin volver a crear el campo).
  useEffect(() => {
    const el = numero.current;
    if (!el) return;
    el.classList.remove('cantidad-numero');
    void el.offsetWidth;
    el.classList.add('cantidad-numero');
  }, [cantidad]);

  const confirmar = (): void => {
    const n = Number(texto);
    if (escribiendo !== null && Number.isInteger(n) && n >= 1) onCambiar(Math.min(n, maximo));
    setEscribiendo(null); // si lo escrito no sirve, se vuelve a la cantidad anterior
  };
  const alto = compacto ? 'h-8' : 'h-10';
  const ancho = compacto ? 'w-8' : 'w-10';
  const colores = variante === 'solido' ? 'bg-acento text-white shadow-[0_3px_10px_rgba(0,0,0,0.22)]' : 'bg-acento-fondo text-acento-tinta';
  const toque = variante === 'solido' ? 'active:bg-white/25' : 'active:bg-acento/20';
  const boton = `${ancho} ${alto} flex shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent text-inherit transition-colors duration-150 ${toque} disabled:cursor-default disabled:opacity-40`;
  const quita = cantidad <= 1 && onQuitar !== undefined;
  return (
    <div role="group" aria-label={`Cantidad de ${nombre}`} className={`contador-cantidad inline-flex items-stretch overflow-hidden rounded-[12px] ${alto} ${colores}`}>
      {quita ? (
        <button type="button" aria-label={`Quitar ${nombre} del pedido`} onClick={onQuitar} className={boton}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
        </button>
      ) : (
        <button type="button" aria-label={`Restar uno a ${nombre}`} disabled={cantidad <= 1} onClick={() => onCambiar(cantidad - 1)} className={`${boton} text-[20px] leading-none font-medium`}>
          <span aria-hidden="true">−</span>
        </button>
      )}
      <input
        ref={numero}
        inputMode="numeric"
        aria-label={`Cantidad de ${nombre}`}
        value={texto}
        onChange={(e) => setEscribiendo(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={confirmar}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), e.preventDefault())}
        className={`${compacto ? 'w-8 text-[13px]' : 'w-9 text-[14.5px]'} min-w-0 border-0 bg-transparent p-0 text-center font-bold text-inherit focus:bg-black/10 focus:outline-none`}
      />
      <button type="button" aria-label={`Sumar uno a ${nombre}`} disabled={cantidad >= maximo} onClick={() => onCambiar(cantidad + 1)} className={boton}>
        <Icono nombre="mas" tamano={compacto ? 16 : 18} grosor={2.2} />
      </button>
    </div>
  );
}

/** Miniatura del producto: su foto o, si no tiene, su ilustración. */
export function Miniatura({ url, nombre, tamano = 40 }: { url: string | null; nombre: string; tamano?: number }) {
  return (
    <span style={{ width: tamano, height: tamano }} className="flex shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-linea bg-suave">
      <ImagenDeProducto url={url} nombre={nombre} recortar />
    </span>
  );
}
