import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { RequierePermiso, RutaProtegida, SoloAnonimos } from './auth/Guardas';
import { useAuth } from './auth/ContextoAuth';
import { LayoutApp } from './layout/LayoutApp';
import { etiquetaDe, SECCIONES, SECCIONES_SECUNDARIAS, type Seccion } from './layout/navegacion';
import { ActualizarPrecios } from './paginas/catalogo/ActualizarPrecios';
import { Catalogo } from './paginas/catalogo/Catalogo';
import { CatalogoComercio } from './paginas/catalogo/CatalogoComercio';
import { PromocionEditor } from './paginas/catalogo/PromocionEditor';
import { PromocionesPagina } from './paginas/catalogo/PromocionesPagina';
import { NuevoPedido } from './paginas/pedidos/NuevoPedido';
import { TomarPedido } from './paginas/pedidos/TomarPedido';
import { PedidoDetalle } from './paginas/pedidos/PedidoDetalle';
import { PedidosPagina } from './paginas/pedidos/PedidosPagina';
import { ComercioDetalle } from './paginas/comercios/ComercioDetalle';
import { ComerciosPagina } from './paginas/comercios/ComerciosPagina';
import { RepartoPagina } from './paginas/reparto/RepartoPagina';
import { UsuariosPagina } from './paginas/usuarios/UsuariosPagina';
import { CobranzasPagina } from './paginas/cobranzas/CobranzasPagina';
import { CuentaComercioPagina } from './paginas/cobranzas/CuentaComercioPagina';
import { MiCuenta } from './paginas/cobranzas/MiCuenta';
import { FacturacionPagina } from './paginas/facturacion/FacturacionPagina';
import { AsistentePagina } from './paginas/asistente/AsistentePagina';
import { ReportesPagina } from './paginas/reportes/ReportesPagina';
import { StockPagina } from './paginas/stock/StockPagina';
import { CobrosServicioPagina } from './paginas/plataforma/CobrosServicioPagina';
import { DistribuidoraDetalle } from './paginas/plataforma/DistribuidoraDetalle';
import { DistribuidorasPagina } from './paginas/plataforma/DistribuidorasPagina';
import { PlanesPagina } from './paginas/plataforma/PlanesPagina';
import { SuscripcionPagina } from './paginas/suscripcion/SuscripcionPagina';
import { Ayuda } from './paginas/Ayuda';
import { CambiarPasswordObligatorio } from './paginas/CambiarPasswordObligatorio';
import { Configuracion } from './paginas/Configuracion';
import { EnConstruccion } from './paginas/EnConstruccion';
import { Inicio } from './paginas/Inicio';
import { Login } from './paginas/Login';
import { NoEncontrada } from './paginas/NoEncontrada';
import { OlvidePassword } from './paginas/OlvidePassword';
import { RestablecerPassword } from './paginas/RestablecerPassword';

/** Pantallas ya construidas. Las demás secciones muestran una pantalla provisoria hasta su etapa. */
const PANTALLAS: Record<string, ReactNode> = {
  '/catalogo': <Catalogo />,
  '/ofertas': <CatalogoComercio key="ofertas" soloOfertas />,
  '/promociones': <PromocionesPagina />,
  '/pedidos': <PedidosPagina />,
  '/stock': <StockPagina />,
  '/cobranzas': <CobranzasPagina />,
  '/cuenta': <MiCuenta />,
  '/facturacion': <FacturacionPagina />,
  '/reportes': <ReportesPagina />,
  '/asistente': <AsistentePagina />,
  '/comercios': <ComerciosPagina />,
  '/reparto': <RepartoPagina />,
  '/usuarios': <UsuariosPagina />,
  '/distribuidoras': <DistribuidorasPagina />,
  '/cobros-servicio': <CobrosServicioPagina />,
  '/planes': <PlanesPagina />,
  '/suscripcion': <SuscripcionPagina />,
};

/** Secciones que tienen su propia ruta más abajo (no pasan por la pantalla genérica de sección). */
const RUTAS_CON_PANTALLA_PROPIA = new Set(['/', '/configuracion', '/ayuda']);

/** Cada sección del menú, protegida por permisos. */
function SeccionDeMenu({ seccion }: { seccion: Seccion }) {
  const { perfil } = useAuth();
  if (!perfil) return null;
  return (
    <RequierePermiso alguno={seccion.permisos} roles={seccion.roles}>
      {PANTALLAS[seccion.ruta] ?? <EnConstruccion titulo={etiquetaDe(seccion, perfil.rol)} descripcion={seccion.descripcion} icono={seccion.icono} />}
    </RequierePermiso>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<SoloAnonimos />}>
        <Route path="/login" element={<Login />} />
        <Route path="/olvide-password" element={<OlvidePassword />} />
      </Route>
      {/* El enlace del email se abre con o sin sesión iniciada. */}
      <Route path="/restablecer-password" element={<RestablecerPassword />} />

      <Route element={<RutaProtegida />}>
        <Route path="/cambiar-password" element={<CambiarPasswordObligatorio />} />
        <Route element={<LayoutApp />}>
          <Route index element={<Inicio />} />
          {[...SECCIONES, ...SECCIONES_SECUNDARIAS].filter((s) => !RUTAS_CON_PANTALLA_PROPIA.has(s.ruta)).map((s) => (
            <Route key={s.ruta} path={s.ruta} element={<SeccionDeMenu seccion={s} />} />
          ))}
          <Route
            path="/promociones/nueva"
            element={
              <RequierePermiso alguno={['productos:gestionar']}>
                <PromocionEditor />
              </RequierePermiso>
            }
          />
          <Route
            path="/catalogo/precios"
            element={
              <RequierePermiso alguno={['productos:gestionar']}>
                <ActualizarPrecios />
              </RequierePermiso>
            }
          />
          <Route
            path="/comercios/:id"
            element={
              <RequierePermiso alguno={['comercios:ver']}>
                <ComercioDetalle />
              </RequierePermiso>
            }
          />
          <Route
            path="/distribuidoras/:id"
            element={
              <RequierePermiso alguno={['plataforma:gestionar']}>
                <DistribuidoraDetalle />
              </RequierePermiso>
            }
          />
          <Route
            path="/cobranzas/:id"
            element={
              <RequierePermiso alguno={['cuenta:ver_todas']}>
                <CuentaComercioPagina />
              </RequierePermiso>
            }
          />
          <Route
            path="/pedidos/tomar/:id"
            element={
              <RequierePermiso alguno={['pedidos:crear']}>
                <TomarPedido />
              </RequierePermiso>
            }
          />
          <Route
            path="/pedidos/nuevo"
            element={
              <RequierePermiso alguno={['pedidos:crear']} roles={['comercio']}>
                <NuevoPedido />
              </RequierePermiso>
            }
          />
          <Route
            path="/pedidos/:id"
            element={
              <RequierePermiso alguno={['pedidos:ver_propios', 'pedidos:ver_cartera', 'pedidos:ver_todos']}>
                <PedidoDetalle />
              </RequierePermiso>
            }
          />
          <Route path="/configuracion" element={<Configuracion />} />
          <Route path="/ayuda" element={<Ayuda />} />
          <Route path="*" element={<NoEncontrada />} />
        </Route>
      </Route>
    </Routes>
  );
}
