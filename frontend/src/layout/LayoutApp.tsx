import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { contadoresPedidos } from '../api/pedidos';
import { obtenerSuscripcion } from '../api/plataforma';
import { listarAlertas } from '../api/stock';
import { useAuth } from '../auth/ContextoAuth';
import { useCarrito } from '../carrito/ContextoCarrito';
import { Alerta } from '../componentes/Alerta';
import { Logo } from '../componentes/Logo';
import { AvisoSinConexion } from '../componentes/AvisoSinConexion';
import { Campana } from '../notificaciones/Campana';
import { AvisosEnPantalla } from '../notificaciones/AvisosEnPantalla';
import { useSincronizarPush } from '../notificaciones/useSincronizarPush';
import { useTiempoReal } from '../notificaciones/useTiempoReal';
import { useEsMovil } from '../utilidades/useEsMovil';
import { BarraLateral } from './BarraLateral';
import { BuscadorGlobal } from './BuscadorGlobal';
import { NavegacionMovil } from './NavegacionMovil';

/**
 * Estructura de la aplicación. En computadora: barra lateral fija a la izquierda sobre fondo cálido y el contenido en
 * una tarjeta blanca grande. En celular: una barra superior chica (marca, búsqueda y avisos) y una barra de
 * navegación abajo, donde llega el pulgar, con las secciones principales y «Más».
 */
const CLAVE_MORA_OCULTA = 'mora-oculta-hasta';

export function LayoutApp() {
  const { perfil, cerrarSesion, tiene } = useAuth();
  const carrito = useCarrito();
  const { avisos, descartar } = useTiempoReal(perfil !== null);
  useSincronizarPush(perfil !== null);
  const navegar = useNavigate();
  const { pathname } = useLocation();
  const esMovil = useEsMovil();
  // Al entrar a otra pantalla (por ejemplo, al abrir un pedido desde una lista), se arranca siempre arriba de todo.
  useEffect(() => {
    try {
      window.scrollTo(0, 0);
      document.getElementById('contenido')?.scrollTo?.(0, 0);
    } catch {
      /* entornos sin desplazamiento (pruebas) */
    }
  }, [pathname]);
  // (El comportamiento de las pestañas —centrarse al tocarlas, animar el contenido— vive en componentes/Pestanas.tsx.)
  // Cantidad de productos con stock bajo, para la insignia del menú (solo quien gestiona stock).
  const alertas = useQuery({ queryKey: ['stock', 'alertas'], queryFn: listarAlertas, enabled: tiene('stock:gestionar'), staleTime: 60_000 });

  // Pedidos que esperan una acción de quien mira, para la insignia de "Pedidos": al repartidor, los listos para repartir
  // (lo mismo que le dice su inicio); al resto del personal, los por confirmar o a revisar.
  const contadores = useQuery({ queryKey: ['pedidos', 'contadores'], queryFn: contadoresPedidos, enabled: tiene('pedidos:ver_todos'), staleTime: 30_000, refetchInterval: 60_000 });
  const pedidosPendientes = perfil?.rol === 'repartidor' && !tiene('pedidos:confirmar') ? (contadores.data?.preparado ?? 0) : (contadores.data?.pendiente ?? 0) + (contadores.data?.revisar ?? 0);

  // Aviso de mora: solo para quien administra la distribuidora y solo si debe cuotas del servicio. Se muestra en el Resumen (y el detalle está en Mi suscripción), no en cada pantalla.
  const suscripcion = useQuery({ queryKey: ['suscripcion'], queryFn: obtenerSuscripcion, enabled: tiene('usuarios:gestionar'), staleTime: 5 * 60_000 });
  const mora = suscripcion.data && Number(suscripcion.data.vencido.importe) > 0 ? suscripcion.data.vencido : null;

  // El aviso de mora se puede ocultar por 8 horas (solo en este navegador).
  const [moraOculta, setMoraOculta] = useState(() => {
    try {
      return Number(localStorage.getItem(CLAVE_MORA_OCULTA) ?? 0) > Date.now();
    } catch {
      return false;
    }
  });
  const ocultarMora = (): void => {
    setMoraOculta(true);
    try {
      localStorage.setItem(CLAVE_MORA_OCULTA, String(Date.now() + 8 * 3_600_000));
    } catch {
      /* sin almacenamiento: se oculta solo hasta recargar */
    }
  };

  if (!perfil) return null;

  const salir = (): void => {
    void cerrarSesion().then(() => navegar('/login', { replace: true }));
  };

  return (
    <div className="min-h-dvh bg-superficie max-lg:pb-[calc(66px+env(safe-area-inset-bottom))] lg:bg-fondo lg:flex lg:h-dvh lg:gap-3 lg:py-4 lg:pr-4 lg:pl-3">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-chico focus:bg-superficie focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:shadow-principal"
      >
        Saltar al contenido
      </a>

      {/* Barra lateral fija (computadora) */}
      <aside className="hidden w-[232px] shrink-0 lg:block">
        <BarraLateral
          perfil={perfil}
          puedeCrearPedido={perfil.rol === 'comercio' && tiene('pedidos:crear')}
          itemsEnPedido={carrito.items.length}
          alertasStock={alertas.data?.total ?? 0}
          pedidosPendientes={pedidosPendientes}
          onCerrarSesion={salir}
        />
      </aside>

      {/* Barra superior (celular): la marca y, a mano, la búsqueda y los avisos */}
      {esMovil && (
        <header aria-label="Barra superior" className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-linea bg-superficie/95 px-4 backdrop-blur">
          <Link to="/" aria-label="SurtidoAPP, ir al inicio" className="flex min-h-11 items-center text-tinta no-underline hover:text-tinta">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <BuscadorGlobal />
            <Campana />
          </div>
        </header>
      )}

      <main
        id="contenido"
        // `key` reinicia el scroll y el foco al cambiar de pantalla.
        key={pathname}
        className="flex min-w-0 flex-1 flex-col gap-4 bg-superficie px-4 pt-4 pb-6 [&>*]:shrink-0 lg:m-0 lg:gap-5 lg:overflow-y-auto lg:rounded-grande lg:px-[30px] lg:py-[26px] lg:shadow-principal"
      >
        {mora && !moraOculta && pathname === '/' && (
          <Alerta tipo="aviso">
            Tenés {mora.cuotas} {mora.cuotas === 1 ? 'cuota vencida' : 'cuotas vencidas'} del servicio. Regularizala para no perder el acceso.{' '}
            <Link to="/suscripcion" className="font-semibold">
              Ver mi suscripción →
            </Link>
            <button type="button" onClick={ocultarMora} className="inline-flex min-h-9 lg:ml-3 cursor-pointer items-center border-0 bg-transparent p-0 text-[13px] font-medium text-aviso underline">
              Ocultar por hoy
            </button>
          </Alerta>
        )}
        <Outlet />
      </main>

      {/* Navegación del celular: abajo, al alcance del pulgar */}
      {esMovil && <NavegacionMovil perfil={perfil} alertasStock={alertas.data?.total ?? 0} pedidosPendientes={pedidosPendientes} itemsEnPedido={carrito.items.length} onCerrarSesion={salir} />}

      <AvisoSinConexion />
      <AvisosEnPantalla avisos={avisos} onDescartar={descartar} />
    </div>
  );
}
