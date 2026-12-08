import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { crearCategoria, eliminarCategoria, listarCategorias, renombrarCategoria, type Categoria } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';

function mensaje(error: unknown): string {
  if (error instanceof ErrorApi) {
    if (error.codigo === 'NOMBRE_EN_USO') return 'Ya existe una categoría con ese nombre';
    if (error.codigo === 'CATEGORIA_CON_PRODUCTOS') return 'La categoría tiene productos. Pasalos a otra categoría antes de eliminarla.';
    return error.message;
  }
  return 'No se pudo completar la operación. Intentá de nuevo.';
}

function FilaCategoria({ categoria, onError }: { categoria: Categoria; onError: (m: string | null) => void }) {
  const cliente = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(categoria.nombre);
  const refrescar = (): Promise<void> => cliente.invalidateQueries({ queryKey: ['categorias'] });

  const renombrar = useMutation({
    mutationFn: () => renombrarCategoria(categoria.id, nombre.trim()),
    onSuccess: async () => {
      onError(null);
      setEditando(false);
      await refrescar();
    },
    onError: (e) => onError(mensaje(e)),
  });
  const eliminar = useMutation({
    mutationFn: () => eliminarCategoria(categoria.id),
    onSuccess: async () => {
      onError(null);
      await refrescar();
    },
    onError: (e) => onError(mensaje(e)),
  });

  if (editando) {
    return (
      <li className="flex items-end gap-2 py-2.5">
        <div className="flex-1">
          <Campo etiqueta={`Nombre de la categoría ${categoria.nombre}`} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoFocus />
        </div>
        <Boton className="h-10" cargando={renombrar.isPending} disabled={nombre.trim().length < 2} onClick={() => renombrar.mutate()}>
          Guardar
        </Boton>
        <Boton
          variante="fantasma"
          className="h-10"
          onClick={() => {
            setEditando(false);
            setNombre(categoria.nombre);
          }}
        >
          Cancelar
        </Boton>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-3 py-2.5 text-[13.5px]">
      <span className="flex-1 font-medium">{categoria.nombre}</span>
      <span className="text-[12px] text-apagado">
        {categoria.cantidadProductos} {categoria.cantidadProductos === 1 ? 'producto' : 'productos'}
      </span>
      <Boton variante="fantasma" className="h-8 px-2.5" onClick={() => setEditando(true)} aria-label={`Renombrar ${categoria.nombre}`}>
        Renombrar
      </Boton>
      <Boton
        variante="fantasma"
        className="h-8 px-2.5 text-error hover:bg-error-fondo"
        cargando={eliminar.isPending}
        disabled={categoria.cantidadProductos > 0}
        title={categoria.cantidadProductos > 0 ? 'Tiene productos: no se puede eliminar' : undefined}
        onClick={() => eliminar.mutate()}
        aria-label={`Eliminar ${categoria.nombre}`}
      >
        Eliminar
      </Boton>
    </li>
  );
}

export function GestorCategorias({ onCerrar }: { onCerrar: () => void }) {
  const cliente = useQueryClient();
  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias });
  const [nueva, setNueva] = useState('');
  const [error, setError] = useState<string | null>(null);

  const crear = useMutation({
    mutationFn: () => crearCategoria(nueva.trim()),
    onSuccess: async () => {
      setNueva('');
      setError(null);
      await cliente.invalidateQueries({ queryKey: ['categorias'] });
    },
    onError: (e) => setError(mensaje(e)),
  });

  function enviar(e: FormEvent): void {
    e.preventDefault();
    if (nueva.trim().length < 2) return setError('Escribí un nombre de al menos 2 letras');
    crear.mutate();
  }

  return (
    <Modal titulo="Categorías" etiqueta="Catálogo" onCerrar={onCerrar}>
      {error && <Alerta tipo="error">{error}</Alerta>}
      <form onSubmit={enviar} className="flex items-end gap-2" noValidate>
        <div className="flex-1">
          <Campo etiqueta="Nueva categoría" value={nueva} onChange={(e) => setNueva(e.target.value)} maxLength={60} placeholder="Por ejemplo: Lácteos" autoComplete="off" />
        </div>
        <Boton type="submit" cargando={crear.isPending} className="h-10">
          Agregar
        </Boton>
      </form>
      {categorias.isLoading && <p className="m-0 text-[13px] text-apagado">Cargando…</p>}
      {categorias.isError && <Alerta tipo="error">No se pudieron cargar las categorías.</Alerta>}
      <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
        {categorias.data?.map((c) => <FilaCategoria key={c.id} categoria={c} onError={setError} />)}
      </ul>
      <div className="flex justify-end border-t border-linea pt-4">
        <Boton variante="secundario" onClick={onCerrar}>
          Listo
        </Boton>
      </div>
    </Modal>
  );
}
