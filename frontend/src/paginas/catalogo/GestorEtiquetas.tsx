import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { listarProductos, type Producto } from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { crearEtiqueta, eliminarEtiqueta, listarEtiquetas, modificarProductosDeEtiqueta, renombrarEtiqueta, type Etiqueta } from '../../api/etiquetas';
import { AgregarProductos } from '../../componentes/AgregarProductos';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Icono } from '../../componentes/Icono';
import { Modal } from '../../componentes/Modal';
import { describirPresentacion } from '../../utilidades/formato';

function mensaje(error: unknown): string {
  if (error instanceof ErrorApi) {
    if (error.codigo === 'ETIQUETA_EN_USO') return 'Ya existe una etiqueta con ese nombre';
    return error.message;
  }
  return 'No se pudo completar la operación. Intentá de nuevo.';
}

const productosTexto = (n: number): string => `${n} ${n === 1 ? 'producto' : 'productos'}`;

/** Los productos de una etiqueta: se ven, se agregan (por nombre, categoría o a mano) y se sacan. */
function ProductosDeEtiqueta({ etiqueta, onVolver }: { etiqueta: Etiqueta; onVolver: () => void }) {
  const cliente = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const productos = useQuery({ queryKey: ['productos', 'de-etiqueta', etiqueta.id], queryFn: () => listarProductos({ etiquetaId: etiqueta.id, estado: 'todos', limite: 100, orden: 'nombre' }) });
  const refrescar = async (): Promise<void> => {
    await Promise.all(['etiquetas', 'productos'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const modificar = useMutation({
    mutationFn: (cambios: { agregar?: number[]; quitar?: number[] }) => modificarProductosDeEtiqueta(etiqueta.id, cambios),
    onSuccess: async () => {
      setError(null);
      await refrescar();
    },
    onError: (e) => setError(mensaje(e)),
  });

  const agregar = (nuevos: Producto[], origen: string): void => {
    const ya = new Set((productos.data?.datos ?? []).map((p) => p.id));
    const faltan = nuevos.filter((p) => !ya.has(p.id));
    if (nuevos.length === 0) setNota(`No hay productos activos ${origen}.`);
    else if (faltan.length === 0) setNota('Esos productos ya tenían la etiqueta.');
    else {
      setNota(`Le pusimos la etiqueta a ${productosTexto(faltan.length)} ${origen}.`);
      modificar.mutate({ agregar: faltan.map((p) => p.id) });
    }
  };

  const lista = productos.data?.datos ?? [];
  return (
    <>
      <button type="button" onClick={onVolver} className="-mb-2 flex min-h-9 w-fit cursor-pointer items-center gap-1 rounded-chico border-0 bg-transparent px-0 text-[14px] font-semibold text-acento hover:underline">
        <Icono nombre="atras" tamano={18} grosor={2.2} />
        Etiquetas
      </button>
      <p className="m-0 text-[13.5px] text-tinta-3">
        Productos con la etiqueta <strong className="text-tinta">{etiqueta.nombre}</strong>. Sumá o sacá los que quieras: se guarda al instante.
      </p>
      {error && <Alerta tipo="error">{error}</Alerta>}

      <AgregarProductos onAgregar={agregar} />
      {nota && (
        <p role="status" className="m-0 text-[12.5px] text-tinta-3">
          {nota}
        </p>
      )}

      <section aria-label={`Productos de ${etiqueta.nombre}`} className="flex flex-col gap-1.5">
        <h3 className="m-0 text-[13px] font-semibold">{productos.isLoading ? 'Cargando…' : productosTexto(lista.length)}</h3>
        {lista.length > 0 && (
          <ul className="m-0 flex max-h-64 list-none flex-col divide-y divide-linea-2 overflow-y-auto rounded-chico border border-linea p-0">
            {lista.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{p.nombre}</span>
                  <span className="text-[12px] text-apagado">
                    {describirPresentacion(p.unidadVenta, p.unidadesPorBulto)}
                    {!p.activo ? ' · Inactivo' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Sacar la etiqueta a ${p.nombre}`}
                  disabled={modificar.isPending}
                  onClick={() => modificar.mutate({ quitar: [p.id] })}
                  className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-apagado hover:bg-suave hover:text-error"
                >
                  <Icono nombre="cerrar" tamano={15} grosor={2.2} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function FilaEtiqueta({ etiqueta, onAbrir, onError }: { etiqueta: Etiqueta; onAbrir: () => void; onError: (m: string | null) => void }) {
  const cliente = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [nombre, setNombre] = useState(etiqueta.nombre);
  const refrescar = async (): Promise<void> => {
    await Promise.all(['etiquetas', 'productos'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const renombrar = useMutation({
    mutationFn: () => renombrarEtiqueta(etiqueta.id, nombre.trim()),
    onSuccess: async () => {
      onError(null);
      setEditando(false);
      await refrescar();
    },
    onError: (e) => onError(mensaje(e)),
  });
  const eliminar = useMutation({
    mutationFn: () => eliminarEtiqueta(etiqueta.id),
    onSuccess: async () => {
      onError(null);
      setConfirmando(false);
      await refrescar();
    },
    onError: (e) => {
      setConfirmando(false);
      onError(mensaje(e));
    },
  });

  if (editando) {
    return (
      <li className="flex items-end gap-2 py-2.5">
        <div className="flex-1">
          <Campo etiqueta={`Nombre de la etiqueta ${etiqueta.nombre}`} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} autoFocus />
        </div>
        <Boton className="h-10" cargando={renombrar.isPending} disabled={nombre.trim().length < 2} onClick={() => renombrar.mutate()}>
          Guardar
        </Boton>
        <Boton
          variante="fantasma"
          className="h-10"
          onClick={() => {
            setEditando(false);
            setNombre(etiqueta.nombre);
          }}
        >
          Cancelar
        </Boton>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px]">
        <button type="button" onClick={onAbrir} aria-label={`Ver los productos de ${etiqueta.nombre}`} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-chico border-0 bg-transparent px-0 text-left text-[14px] font-semibold text-tinta hover:text-acento">
          <span className="truncate">{etiqueta.nombre}</span>
          <span className="shrink-0 font-normal text-apagado">({etiqueta.cantidadProductos})</span>
        </button>
        <Boton variante="secundario" className="h-8 px-2.5" onClick={onAbrir} aria-label={`Productos de ${etiqueta.nombre}`}>
          Productos
        </Boton>
        <Boton variante="fantasma" className="h-8 px-2.5" onClick={() => setEditando(true)} aria-label={`Renombrar ${etiqueta.nombre}`}>
          Renombrar
        </Boton>
        <Boton variante="fantasma" className="h-8 px-2.5 text-error! hover:bg-error-fondo!" onClick={() => setConfirmando(true)} aria-label={`Eliminar ${etiqueta.nombre}`}>
          Eliminar
        </Boton>
      </div>
      {confirmando && (
        <div role="alert" className="flex flex-col gap-2 rounded-chico bg-error-fondo px-3 py-2.5 text-[13px] text-[#a3262b]">
          <span>
            ¿Eliminar la etiqueta <strong>{etiqueta.nombre}</strong>? Los productos no se tocan: solo dejan de tenerla.
          </span>
          <span className="flex gap-2">
            <Boton className="h-9 bg-error hover:bg-[#c93a3f]" cargando={eliminar.isPending} onClick={() => eliminar.mutate()}>
              Sí, eliminarla
            </Boton>
            <Boton variante="secundario" className="h-9" onClick={() => setConfirmando(false)}>
              No
            </Boton>
          </span>
        </div>
      )}
    </li>
  );
}

/** Etiquetas de productos: se crean, se renombran, se eliminan y se les asignan productos. */
export function GestorEtiquetas({ onCerrar }: { onCerrar: () => void }) {
  const cliente = useQueryClient();
  const etiquetas = useQuery({ queryKey: ['etiquetas'], queryFn: listarEtiquetas });
  const [nueva, setNueva] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);

  const crear = useMutation({
    mutationFn: () => crearEtiqueta(nueva.trim()),
    onSuccess: async (creada) => {
      setNueva('');
      setError(null);
      await cliente.invalidateQueries({ queryKey: ['etiquetas'] });
      setAbierta(creada.id); // se la abre para empezar a ponerle productos
    },
    onError: (e) => setError(mensaje(e)),
  });
  function enviar(e: FormEvent): void {
    e.preventDefault();
    if (nueva.trim().length < 2) return setError('Escribí un nombre de al menos 2 letras');
    crear.mutate();
  }

  const detalle = abierta === null ? null : (etiquetas.data?.find((e) => e.id === abierta) ?? null);
  return (
    <Modal titulo="Etiquetas" etiqueta="Catálogo" onCerrar={onCerrar} ancho={560}>
      {detalle ? (
        <ProductosDeEtiqueta etiqueta={detalle} onVolver={() => setAbierta(null)} />
      ) : (
        <>
          <p className="m-0 text-[13.5px] text-tinta-3">
            Además de la categoría, un producto puede tener varias etiquetas (una marca, «sin TACC», «verano»…). Sirven, por ejemplo, para poner en oferta de una vez todos los productos de una etiqueta.
          </p>
          {error && <Alerta tipo="error">{error}</Alerta>}
          <form onSubmit={enviar} className="flex items-end gap-2" noValidate>
            <div className="flex-1">
              <Campo etiqueta="Nueva etiqueta" value={nueva} onChange={(e) => setNueva(e.target.value)} maxLength={40} placeholder="Por ejemplo: Arcor" autoComplete="off" />
            </div>
            <Boton type="submit" cargando={crear.isPending} className="h-10">
              Agregar
            </Boton>
          </form>
          {etiquetas.isLoading && <p className="m-0 text-[13px] text-apagado">Cargando…</p>}
          {etiquetas.data && etiquetas.data.length === 0 && <p className="m-0 text-[13px] text-apagado">Todavía no hay etiquetas.</p>}
          {etiquetas.data && etiquetas.data.length > 0 && (
            <ul aria-label="Etiquetas" className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
              {etiquetas.data.map((e) => (
                <FilaEtiqueta key={e.id} etiqueta={e} onAbrir={() => setAbierta(e.id)} onError={setError} />
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}
