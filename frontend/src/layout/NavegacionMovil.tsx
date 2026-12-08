import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import type { Perfil } from '../api/auth';
import { Icono } from '../componentes/Icono';
import { Modal } from '../componentes/Modal';
import { ETIQUETA_ROL, iniciales } from '../utilidades/formato';
import { etiquetaDe, SECCIONES, SECCIONES_SECUNDARIAS, seccionesVisibles, type Seccion } from './navegacion';

/**
 * Qué secciones van en la barra de abajo (las 4 de uso diario, al alcance del pulgar). El resto está en «Más».
 * Se toman las primeras que el usuario puede ver, en este orden de importancia.
 */
const PRIORIDAD_PERSONAL = ['/', '/pedidos', '/asistente', '/comercios', '/cobranzas', '/catalogo', '/stock'];
const PRIORIDAD_REPARTIDOR = ['/pedidos', '/comercios', '/cobranzas', '/'];
const PRIORIDAD_ADMINISTRATIVO = ['/', '/cobranzas', '/facturacion', '/pedidos'];
const PRIORIDAD_DEPOSITO = ['/pedidos', '/stock', '/catalogo', '/'];
const PRIORIDAD_COMERCIO = ['/', '/catalogo', '/pedidos', '/cuenta'];
const PRIORIDAD_PREVENTISTA = ['/', '/comercios', '/pedidos', '/catalogo'];
const PRIORIDAD_DUENO = ['/', '/distribuidoras', '/cobros-servicio', '/planes'];

export function seccionesDeLaBarra(perfil: Perfil): Seccion[] {
  const visibles = seccionesVisibles(SECCIONES, perfil);
  const orden = perfil.rol === 'comercio' ? PRIORIDAD_COMERCIO : perfil.rol === 'dueno' ? PRIORIDAD_DUENO : perfil.rol === 'repartidor' ? PRIORIDAD_REPARTIDOR : perfil.rol === 'administrativo' ? PRIORIDAD_ADMINISTRATIVO : perfil.rol === 'deposito' ? PRIORIDAD_DEPOSITO : perfil.rol === 'preventista' ? PRIORIDAD_PREVENTISTA : PRIORIDAD_PERSONAL;
  return orden.flatMap((ruta) => visibles.find((s) => s.ruta === ruta) ?? []).slice(0, 4);
}

interface Props {
  perfil: Perfil;
  /** Productos con stock bajo y pedidos por atender: se muestran como número sobre el ícono. */
  alertasStock: number;
  pedidosPendientes: number;
  /** Productos que el comercio ya sumó a su pedido en curso. */
  itemsEnPedido: number;
  onCerrarSesion: () => void;
}

/** Número chico sobre un ícono (pedidos por atender, stock bajo, productos en el pedido). */
function Contador({ valor, etiqueta }: { valor: number; etiqueta: string }) {
  if (valor <= 0) return null;
  return (
    <span aria-label={etiqueta} className="absolute -top-1 left-[55%] flex h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 text-[10px] leading-none font-semibold text-white">
      {valor > 99 ? '99+' : valor}
    </span>
  );
}

/**
 * Navegación del celular: barra fija abajo con las secciones principales y «Más» (el resto, la cuenta y salir).
 * Los controles quedan donde llega el pulgar, en lugar de un menú escondido arriba.
 */
export function NavegacionMovil({ perfil, alertasStock, pedidosPendientes, itemsEnPedido, onCerrarSesion }: Props) {
  const [masAbierto, setMasAbierto] = useState(false);
  const { pathname } = useLocation();
  const barra = seccionesDeLaBarra(perfil);
  const enBarra = new Set(barra.map((s) => s.ruta));
  const restantes = [...seccionesVisibles(SECCIONES, perfil), ...seccionesVisibles(SECCIONES_SECUNDARIAS, perfil)].filter((s) => !enBarra.has(s.ruta));
  const masActivo = restantes.some((s) => (s.ruta === '/' ? pathname === '/' : pathname === s.ruta || pathname.startsWith(`${s.ruta}/`)));
  const contexto = perfil.comercio ? perfil.comercio.nombre : perfil.distribuidora.nombre;

  const contadorDe = (ruta: string): { valor: number; etiqueta: string } =>
    ruta === '/pedidos' ? { valor: pedidosPendientes, etiqueta: `${pedidosPendientes} pedidos por atender` } : ruta === '/catalogo' && perfil.rol === 'comercio' ? { valor: itemsEnPedido, etiqueta: `${itemsEnPedido} productos en tu pedido` } : { valor: 0, etiqueta: '' };
  const stockEnMas = !enBarra.has('/stock') && alertasStock > 0;

  return (
    <>
      <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-borde bg-superficie pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(17,19,24,0.06)] lg:hidden">
        {barra.map((s) => {
          const c = contadorDe(s.ruta);
          return (
            <NavLink
              key={s.ruta}
              to={s.ruta}
              end={s.ruta === '/'}
              className={({ isActive }) => `flex min-h-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] no-underline transition-colors ${isActive ? 'font-semibold text-acento' : 'font-medium text-tinta-3'}`}
            >
              <span className="relative">
                <Icono nombre={s.icono} tamano={22} grosor={1.8} />
                <Contador valor={c.valor} etiqueta={c.etiqueta} />
              </span>
              <span className="max-w-full truncate">{corto(etiquetaDe(s, perfil.rol))}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMasAbierto(true)}
          aria-label={stockEnMas ? `Más opciones (${alertasStock} alertas de stock)` : 'Más opciones'}
          aria-haspopup="dialog"
          className={`flex min-h-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent px-1 text-[11px] ${masActivo ? 'font-semibold text-acento' : 'font-medium text-tinta-3'}`}
        >
          <span className="relative">
            <Icono nombre="menu" tamano={22} grosor={1.8} />
            {stockEnMas && <span aria-hidden="true" className="absolute -top-0.5 -right-1 size-2 rounded-full bg-error" />}
          </span>
          <span>Más</span>
        </button>
      </nav>

      {masAbierto && (
        <Modal titulo="Menú" etiqueta={contexto} onCerrar={() => setMasAbierto(false)} ancho={520}>
          <nav aria-label="Más secciones" className="grid grid-cols-3 gap-2.5" onClick={(e) => (e.target as HTMLElement).closest('a') && setMasAbierto(false)}>
            {restantes.map((s) => (
              <Link key={s.ruta} to={s.ruta} className="relative flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-medio border border-borde bg-suave-2 px-1.5 py-2.5 text-center text-[12px] leading-tight font-medium text-tinta no-underline hover:bg-suave hover:text-tinta">
                <span className="relative">
                  <Icono nombre={s.icono} tamano={22} grosor={1.8} className="text-tinta-3" />
                  {s.ruta === '/stock' && <Contador valor={alertasStock} etiqueta={`${alertasStock} alertas`} />}
                </span>
                {etiquetaDe(s, perfil.rol)}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-3 border-t border-linea pt-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-oscuro text-[13px] font-semibold text-white">{iniciales(perfil.nombre)}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-semibold">{perfil.nombre}</span>
              <span className="truncate text-[12.5px] text-apagado">{ETIQUETA_ROL[perfil.rol]}</span>
            </span>
            <button type="button" onClick={() => { setMasAbierto(false); onCerrarSesion(); }} className="flex h-10 items-center gap-2 rounded-chico border border-borde-2 bg-superficie px-3.5 text-[13px] font-semibold text-tinta shadow-suave hover:bg-suave-2">
              <Icono nombre="salir" tamano={16} />
              Salir
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Nombres cortos para que entren cinco en la barra. */
function corto(nombre: string): string {
  const cortos: Record<string, string> = { 'Catálogo y precios': 'Catálogo', 'Cobros del servicio': 'Cobros' };
  return cortos[nombre] ?? nombre;
}
