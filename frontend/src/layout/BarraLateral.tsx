import { Link, NavLink } from 'react-router';
import type { Perfil } from '../api/auth';
import { Icono } from '../componentes/Icono';
import { Logo } from '../componentes/Logo';
import { ETIQUETA_ROL, iniciales } from '../utilidades/formato';
import { etiquetaDe, SECCIONES, SECCIONES_SECUNDARIAS, seccionesVisibles, type Seccion } from './navegacion';

function ItemMenu({ seccion, perfil, contador = 0 }: { seccion: Seccion; perfil: Perfil; contador?: number }) {
  return (
    <NavLink
      to={seccion.ruta}
      end={seccion.ruta === '/'}
      className={({ isActive }) =>
        `flex h-9 items-center gap-2.5 rounded-chico px-2.5 text-[13.5px] no-underline transition-colors ${
          isActive
            ? 'bg-superficie font-semibold text-tinta shadow-suave'
            : 'font-medium text-tinta-2 hover:bg-white/60 hover:text-tinta-2'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icono nombre={seccion.icono} className={isActive ? 'text-acento' : 'text-tinta-3'} />
          <span className="flex-1">{etiquetaDe(seccion, perfil.rol)}</span>
          {contador > 0 && (
            <span className="text-[12px] font-medium text-apagado" aria-label={`${contador} alertas`}>
              {contador}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

interface Props {
  perfil: Perfil;
  puedeCrearPedido: boolean;
  /** Productos que el comercio ya agregó a su pedido en curso (cambia el botón a "Mi pedido"). */
  itemsEnPedido?: number;
  /** Productos con stock bajo (se muestra junto a "Stock"). */
  alertasStock?: number;
  /** Pedidos por confirmar o a revisar (se muestra junto a "Pedidos"). */
  pedidosPendientes?: number;
  onCerrarSesion: () => void;
  /** Se llama al elegir una opción (para cerrar el menú en el celular). */
  onNavegar?: () => void;
}

export function BarraLateral({ perfil, puedeCrearPedido, itemsEnPedido = 0, alertasStock = 0, pedidosPendientes = 0, onCerrarSesion, onNavegar }: Props) {
  const principales = seccionesVisibles(SECCIONES, perfil);
  const secundarias = seccionesVisibles(SECCIONES_SECUNDARIAS, perfil);
  const contexto = perfil.comercio
    ? { nombre: perfil.comercio.nombre, detalle: 'Comercio cliente' }
    : { nombre: perfil.distribuidora.nombre, detalle: 'Panel de gestión' };

  return (
    <div className="flex h-full flex-col gap-3.5 px-1 py-2" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavegar?.()}>
      <div className="px-2">
        <Link to="/" aria-label="SurtidoAPP, ir al inicio" className="text-tinta no-underline hover:text-tinta">
          <Logo />
        </Link>
      </div>

      <div className="flex items-center gap-2.5 rounded-[10px] border border-borde-2 bg-suave-2 px-2.5 py-2">
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[7px] bg-[#e4e1db] text-[11px] font-bold text-tinta-2">
          {iniciales(contexto.nombre)}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13px] font-semibold">{contexto.nombre}</span>
          <span className="truncate text-[12px] text-apagado">{contexto.detalle}</span>
        </span>
      </div>

      {puedeCrearPedido && (
        <Link
          to={itemsEnPedido > 0 ? '/pedidos/nuevo' : '/catalogo'}
          className="flex h-[38px] items-center justify-center gap-2 rounded-[10px] border border-borde-2 bg-superficie text-[13px] font-semibold text-tinta no-underline shadow-suave hover:bg-suave-2 hover:text-tinta"
        >
          <Icono nombre={itemsEnPedido > 0 ? 'pedidos' : 'mas'} tamano={14} grosor={2.2} />
          {itemsEnPedido > 0 ? `Mi pedido (${itemsEnPedido})` : 'Nuevo pedido'}
        </Link>
      )}

      <nav aria-label="Principal" className="mt-1 flex flex-col gap-0.5">
        {principales.map((s) => (
          <ItemMenu key={s.ruta} seccion={s} perfil={perfil} contador={s.ruta === '/stock' ? alertasStock : s.ruta === '/pedidos' ? pedidosPendientes : 0} />
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5">
        <nav aria-label="Secundario" className="flex flex-col gap-0.5">
          {secundarias.map((s) => (
            <ItemMenu key={s.ruta} seccion={s} perfil={perfil} />
          ))}
        </nav>

        <div className="flex items-center gap-2.5 px-2 pt-3 pb-1">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-oscuro text-[12px] font-semibold text-white">
            {iniciales(perfil.nombre)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] font-semibold">{perfil.nombre}</span>
            <span className="truncate text-[12px] text-apagado">{ETIQUETA_ROL[perfil.rol]}</span>
          </span>
          <button
            type="button"
            onClick={onCerrarSesion}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="flex size-8 shrink-0 items-center justify-center rounded-chico text-tinta-3 hover:bg-white/70 hover:text-tinta"
          >
            <Icono nombre="salir" tamano={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
