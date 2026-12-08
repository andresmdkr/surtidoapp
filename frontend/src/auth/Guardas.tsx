import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import type { Permiso, Rol } from '../api/auth';
import { PantallaCarga } from '../componentes/PantallaCarga';
import { useAuth } from './ContextoAuth';

/** Rutas que exigen sesión iniciada. Si la cuenta tiene la contraseña temporal, obliga a cambiarla primero. */
export function RutaProtegida() {
  const { fase, perfil } = useAuth();
  const ubicacion = useLocation();

  if (fase === 'cargando') return <PantallaCarga />;
  if (fase === 'anonimo' || !perfil) {
    return <Navigate to="/login" replace />;
  }
  const enCambioObligatorio = ubicacion.pathname === '/cambiar-password';
  if (perfil.debeCambiarPassword && !enCambioObligatorio) return <Navigate to="/cambiar-password" replace />;
  if (!perfil.debeCambiarPassword && enCambioObligatorio) return <Navigate to="/" replace />;
  return <Outlet />;
}

/** Rutas para quien todavía no inició sesión (login, olvidé mi contraseña): si ya hay sesión, va al Resumen. */
export function SoloAnonimos() {
  const { fase } = useAuth();
  if (fase === 'cargando') return <PantallaCarga />;
  // Al iniciar sesión se entra siempre por el Resumen: volver a la pantalla anterior podía caer en una sección
  // a la que el rol del usuario nuevo no tiene acceso.
  if (fase === 'autenticado') return <Navigate to="/" replace />;
  return <Outlet />;
}

/**
 * Muestra el contenido solo si el usuario tiene alguno de los permisos (y, si se indican, uno de los
 * roles); si no, un aviso de acceso denegado. Es una comodidad de la interfaz: la seguridad real la
 * aplica siempre el servidor.
 */
export function RequierePermiso({
  alguno,
  roles,
  children,
}: {
  alguno: readonly Permiso[];
  roles?: readonly Rol[] | undefined;
  children: ReactNode;
}) {
  const { perfil, tieneAlguno } = useAuth();
  if (!perfil || !tieneAlguno(alguno) || (roles && !roles.includes(perfil.rol))) return <SinAcceso />;
  return <>{children}</>;
}

export function SinAcceso() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
      <h1 className="font-serif text-[26px] font-medium">No tenés acceso a esta sección</h1>
      <p className="max-w-sm text-[13.5px] text-tinta-3">
        Tu usuario no tiene permiso para ver esta pantalla. Si creés que es un error, consultá con el administrador.
      </p>
      <Link to="/" className="text-[13px] font-semibold">
        Volver al inicio
      </Link>
    </div>
  );
}
