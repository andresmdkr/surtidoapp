import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { editarUsuario, restablecerPasswordDeUsuario } from '../../api/usuarios';
import { Boton } from '../../componentes/Boton';
import { ContrasenaTemporal } from '../../componentes/ContrasenaTemporal';

interface Props {
  usuario: { id: number; nombre: string; email: string; activo: boolean };
  /** El usuario logueado no puede darse de baja a sí mismo. */
  esUnoMismo?: boolean;
  onError?: (mensaje: string | null) => void;
}

/** Botones "Restablecer contraseña" y "Desactivar/Activar" de una fila de usuario. */
export function AccionesDeUsuario({ usuario, esUnoMismo = false, onError }: Props) {
  const cliente = useQueryClient();
  const [temporal, setTemporal] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<'password' | null>(null);
  const refrescar = (): Promise<unknown> => Promise.all(['usuarios', 'comercio'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  const informar = (error: unknown): void => onError?.(error instanceof ErrorApi ? error.message : 'No se pudo completar la operación. Intentá de nuevo.');

  const cambiarEstado = useMutation({
    mutationFn: () => editarUsuario(usuario.id, { activo: !usuario.activo }),
    onSuccess: async () => {
      onError?.(null);
      await refrescar();
    },
    onError: informar,
  });
  const restablecer = useMutation({
    mutationFn: () => restablecerPasswordDeUsuario(usuario.id),
    onSuccess: async ({ passwordTemporal }) => {
      onError?.(null);
      setConfirmando(null);
      setTemporal(passwordTemporal);
      await refrescar();
    },
    onError: informar,
  });

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {confirmando === 'password' ? (
        <>
          <span className="text-[12px] text-tinta-3">¿Generar una contraseña nueva?</span>
          <Boton className="h-8 px-3" cargando={restablecer.isPending} onClick={() => restablecer.mutate()}>
            Sí, generar
          </Boton>
          <Boton variante="fantasma" className="h-8 px-2.5" onClick={() => setConfirmando(null)}>
            No
          </Boton>
        </>
      ) : (
        <>
          <Boton variante="secundario" className="h-8 px-3" aria-label={`Restablecer la contraseña de ${usuario.nombre}`} onClick={() => setConfirmando('password')}>
            Restablecer contraseña
          </Boton>
          <Boton
            variante="fantasma"
            className={`h-8 px-3 ${usuario.activo ? 'text-error hover:bg-error-fondo' : ''}`}
            cargando={cambiarEstado.isPending}
            disabled={esUnoMismo}
            title={esUnoMismo ? 'No podés desactivar tu propio usuario' : undefined}
            aria-label={`${usuario.activo ? 'Desactivar' : 'Activar'} a ${usuario.nombre}`}
            onClick={() => cambiarEstado.mutate()}
          >
            {usuario.activo ? 'Desactivar' : 'Activar'}
          </Boton>
        </>
      )}
      {temporal && <ContrasenaTemporal nombre={usuario.nombre} email={usuario.email} password={temporal} onCerrar={() => setTemporal(null)} />}
    </div>
  );
}
