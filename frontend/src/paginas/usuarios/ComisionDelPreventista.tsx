import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { editarUsuario } from '../../api/usuarios';
import { Boton } from '../../componentes/Boton';

const mostrar = (n: number): string => String(n).replace('.', ',');

/**
 * Comisión de un preventista, en la fila del usuario: se ve el porcentaje y, al tocarlo, se edita ahí mismo.
 * Vacío = sin comisión; Escape cancela.
 */
export function ComisionDelPreventista({ usuario, onError }: { usuario: { id: number; nombre: string; comisionPorcentaje: number | null }; onError?: (mensaje: string | null) => void }) {
  const cliente = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const guardar = useMutation({
    mutationFn: () => editarUsuario(usuario.id, { comisionPorcentaje: valor.trim() === '' ? null : Number(valor.trim().replace(',', '.')) }),
    onSuccess: async () => {
      onError?.(null);
      setEditando(false);
      await cliente.invalidateQueries({ queryKey: ['usuarios'] });
    },
    onError: (error) => onError?.(error instanceof ErrorApi ? error.message : 'No se pudo guardar la comisión. Intentá de nuevo.'),
  });

  if (!editando) {
    return (
      <button
        type="button"
        aria-label={`Cambiar la comisión de ${usuario.nombre}`}
        onClick={() => { setValor(usuario.comisionPorcentaje === null ? '' : mostrar(usuario.comisionPorcentaje)); setEditando(true); }}
        className="cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-enlace hover:underline"
      >
        {usuario.comisionPorcentaje === null ? 'Cargar comisión' : `Comisión ${mostrar(usuario.comisionPorcentaje)} %`}
      </button>
    );
  }
  return (
    <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); guardar.mutate(); }}>
      <input
        aria-label={`Comisión de ${usuario.nombre} (%)`}
        inputMode="decimal"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        placeholder="%"
        autoFocus
        title="Enter guarda; Escape cancela"
        onKeyDown={(e) => { if (e.key === 'Escape') setEditando(false); }}
        className="h-8 w-14 rounded-chico border border-borde bg-superficie px-2 text-[13px] focus:border-acento focus:outline-none"
      />
      <Boton type="submit" className="h-8 px-2.5" cargando={guardar.isPending}>
        Guardar
      </Boton>
    </form>
  );
}
