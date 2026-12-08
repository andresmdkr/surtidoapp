import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { borrarConversaciones } from '../paginas/asistente/conversacion';
import { cambiarPasswordApi, cerrarSesionApi, iniciarSesionApi, obtenerPerfil, type Perfil, type Permiso } from '../api/auth';
import { alExpirarLaSesion, motivoDeSinServicio, renovarSesion } from '../api/cliente';

type Fase = 'cargando' | 'anonimo' | 'autenticado';

interface ValorAuth {
  fase: Fase;
  perfil: Perfil | null;
  /** Aviso para mostrar en el login (por ejemplo, "tu sesión venció"). */
  aviso: string | null;
  iniciarSesion: (email: string, password: string) => Promise<void>;
  cerrarSesion: () => Promise<void>;
  cambiarPassword: (actual: string, nueva: string) => Promise<void>;
  /** ¿El usuario tiene este permiso? */
  tiene: (permiso: Permiso) => boolean;
  /** ¿Tiene al menos uno de estos permisos? Una lista vacía significa "sin restricción". */
  tieneAlguno: (permisos: readonly Permiso[]) => boolean;
}

const Contexto = createContext<ValorAuth | null>(null);

export function ProveedorAuth({ children }: { children: ReactNode }) {
  const [fase, setFase] = useState<Fase>('cargando');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const consultas = useQueryClient();

  // Al quedar sin sesión se vacía la caché: el próximo usuario nunca ve datos del anterior.
  useEffect(() => {
    if (fase === 'anonimo') consultas.clear();
  }, [fase, consultas]);

  // Al abrir la app se intenta recuperar la sesión con la cookie. `renovarSesion` comparte una única
  // petición, así que React.StrictMode (que ejecuta este efecto dos veces en desarrollo) no genera
  // dos renovaciones simultáneas.
  useEffect(() => {
    let cancelado = false;
    alExpirarLaSesion((motivo) => {
      setPerfil(null);
      setFase('anonimo');
      setAviso(motivo ?? 'Tu sesión venció. Volvé a ingresar.');
    });
    void (async () => {
      if (await renovarSesion()) {
        try {
          const datos = await obtenerPerfil();
          if (!cancelado) {
            setPerfil(datos);
            setFase('autenticado');
          }
          return;
        } catch {
          /* sin perfil: se trata como sin sesión */
        }
      }
      if (!cancelado) {
        // Si el servicio de la distribuidora está suspendido, se explica en el ingreso en lugar de mostrar un login mudo.
        const motivo = motivoDeSinServicio();
        if (motivo) setAviso(motivo);
        setFase('anonimo');
      }
    })();
    return () => {
      cancelado = true;
      alExpirarLaSesion(null);
    };
  }, []);

  const iniciarSesion = useCallback(async (email: string, password: string) => {
    await iniciarSesionApi(email, password);
    const datos = await obtenerPerfil();
    setAviso(null);
    setPerfil(datos);
    setFase('autenticado');
  }, []);

  const cerrarSesion = useCallback(async () => {
    try {
      await cerrarSesionApi();
    } finally {
      borrarConversaciones(); // las conversaciones del asistente son datos del negocio: no quedan en el dispositivo al salir
      setPerfil(null);
      setAviso(null);
      setFase('anonimo');
    }
  }, []);

  const cambiarPassword = useCallback(async (actual: string, nueva: string) => {
    await cambiarPasswordApi(actual, nueva);
    // El perfil cambia (ya no debe cambiar la contraseña), así que se vuelve a pedir.
    setPerfil(await obtenerPerfil());
  }, []);

  const valor = useMemo<ValorAuth>(() => {
    const permisos = new Set<Permiso>(perfil?.permisos ?? []);
    return {
      fase,
      perfil,
      aviso,
      iniciarSesion,
      cerrarSesion,
      cambiarPassword,
      tiene: (permiso) => permisos.has(permiso),
      tieneAlguno: (lista) => lista.length === 0 || lista.some((p) => permisos.has(p)),
    };
  }, [fase, perfil, aviso, iniciarSesion, cerrarSesion, cambiarPassword]);

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAuth(): ValorAuth {
  const valor = useContext(Contexto);
  if (!valor) throw new Error('useAuth debe usarse dentro de <ProveedorAuth>');
  return valor;
}
