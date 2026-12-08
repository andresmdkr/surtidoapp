import type { ReactNode } from 'react';
import { Icono } from '../componentes/Icono';
import { Logo } from '../componentes/Logo';

/**
 * El camino de un pedido, que es lo que tienen en común todos los que entran: el comercio que pide, la distribuidora
 * que prepara y el repartidor que entrega. Se muestra al costado del formulario (solo en computadora).
 */
const PASOS = [
  { icono: 'pedidos', titulo: 'El comercio pide', texto: 'Arma su pedido desde el celular, cuando quiere.' },
  { icono: 'stock', titulo: 'La distribuidora prepara', texto: 'Lo confirma, separa la mercadería y lo deja listo.' },
  { icono: 'reparto', titulo: 'El reparto entrega', texto: 'Llega el día de reparto de la zona y queda anotado en la cuenta.' },
] as const;

/**
 * Marco de las pantallas de acceso (login, recuperación de contraseña): la tarjeta con el formulario sobre el fondo cálido.
 * En computadora se suma, al costado, un panel con el degradé de la marca que cuenta el camino de un pedido; en el
 * celular no aparece.
 */
export function PlantillaAcceso({ titulo, descripcion, children, pie }: { titulo: string; descripcion?: string; children: ReactNode; pie?: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-fondo lg:gap-4 lg:p-4">
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
        <main className="w-full max-w-[400px] rounded-grande bg-superficie p-6 shadow-principal sm:p-8">
          <div className="mb-6">
            <Logo />
          </div>
          <h1 className="m-0 font-serif text-[26px] leading-tight font-medium tracking-[-0.01em]">{titulo}</h1>
          {descripcion && <p className="mt-1.5 mb-0 text-[13.5px] text-tinta-3">{descripcion}</p>}
          <div className="mt-6">{children}</div>
          {pie && <div className="mt-5 text-center text-[13px]">{pie}</div>}
        </main>
        <p className="m-0 text-[12px] text-apagado">SurtidoAPP · pedidos entre distribuidoras y comercios</p>
      </div>

      <aside aria-label="Cómo funciona SurtidoAPP" className="bloque-destacado hidden flex-1 items-center justify-center rounded-grande p-10 lg:flex">
        <div className="flex max-w-[420px] flex-col gap-7">
          <p className="m-0 font-serif text-[34px] leading-[1.15] font-medium tracking-[-0.01em] text-oscuro">Del pedido a la entrega, todos en el mismo lugar.</p>
          <ol className="m-0 flex list-none flex-col p-0">
            {PASOS.map((paso, i) => (
              <li key={paso.titulo} className="flex gap-3.5">
                {/* El círculo del paso y, debajo, la línea que lo une con el siguiente. */}
                <span className="flex flex-col items-center">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-superficie text-acento shadow-destacada">
                    <Icono nombre={paso.icono} tamano={18} grosor={2.1} />
                  </span>
                  {i < PASOS.length - 1 && <span className="w-0.5 flex-1 bg-superficie/70" />}
                </span>
                <span className={`flex flex-col gap-0.5 pt-1.5 ${i < PASOS.length - 1 ? 'pb-6' : ''}`}>
                  <span className="text-[15px] font-semibold text-oscuro">{paso.titulo}</span>
                  <span className="text-[13.5px] leading-snug text-tinta-2">{paso.texto}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  );
}
