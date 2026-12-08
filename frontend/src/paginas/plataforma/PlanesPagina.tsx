import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { crearPlan, editarPlan, listarPlanes, type Plan } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { Insignia } from '../../componentes/Insignia';
import { Modal } from '../../componentes/Modal';
import { Encabezado } from '../../layout/Encabezado';
import { formatearMoneda, parsearImporte } from '../../utilidades/formato';

function PlanFormulario({ plan, onCerrar }: { plan?: Plan | undefined; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const [nombre, setNombre] = useState(plan?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(plan?.descripcion ?? '');
  const [precio, setPrecio] = useState(plan ? String(Number(plan.precioMensual)) : '');
  const [activo, setActivo] = useState(plan?.activo ?? true);
  const [errores, setErrores] = useState<{ nombre?: string; precio?: string; general?: string }>({});

  const guardar = useMutation({
    mutationFn: (datos: { nombre: string; descripcion: string | null; precioMensual: string; activo: boolean }) => (plan ? editarPlan(plan.id, datos) : crearPlan(datos)),
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: ['plataforma-planes'] });
      onCerrar();
    },
    onError: (error) => {
      if (error instanceof ErrorApi && error.codigo === 'NOMBRE_EN_USO') return setErrores({ nombre: 'Ya existe un plan con ese nombre' });
      setErrores({ general: error instanceof ErrorApi ? error.message : 'No se pudo guardar el plan.' });
    },
  });

  function enviar(e: FormEvent): void {
    e.preventDefault();
    const nuevos: typeof errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre del plan';
    const importe = parsearImporte(precio);
    if (importe === null) nuevos.precio = 'Escribí el precio mensual';
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0 || importe === null) return;
    guardar.mutate({ nombre: nombre.trim(), descripcion: descripcion.trim() || null, precioMensual: importe, activo });
  }

  return (
    <Modal titulo={plan ? 'Editar plan' : 'Nuevo plan'} etiqueta="Planes" onCerrar={onCerrar} ancho={480}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => { setNombre(e.target.value); setErrores((x) => ({ ...x, nombre: undefined })); }} error={errores.nombre} maxLength={60} autoComplete="off" />
        <Campo etiqueta="Descripción" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={300} ayuda="Opcional: qué incluye" autoComplete="off" />
        <Campo etiqueta="Precio mensual" inputMode="decimal" value={precio} onChange={(e) => { setPrecio(e.target.value); setErrores((x) => ({ ...x, precio: undefined })); }} error={errores.precio} ayuda={plan ? 'Cambiarlo no altera las cuotas ya emitidas ni el precio de las distribuidoras que ya lo contrataron' : undefined} autoComplete="off" />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} className="size-4 accent-acento" />
          Disponible para nuevas distribuidoras
        </label>
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardar.isPending}>
            Guardar plan
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

/** Planes del servicio: cuánto se le cobra por mes a una distribuidora. */
export function PlanesPagina() {
  const planes = useQuery({ queryKey: ['plataforma-planes'], queryFn: listarPlanes });
  const [editando, setEditando] = useState<Plan | 'nuevo' | null>(null);

  return (
    <>
      <Encabezado titulo="Planes" subtitulo="Lo que se le cobra por mes a cada distribuidora. Podés ponerle un precio distinto a una distribuidora puntual." />
      <div className="flex justify-end">
        <Boton onClick={() => setEditando('nuevo')}>
          <Icono nombre="mas" tamano={14} grosor={2.2} />
          Nuevo plan
        </Boton>
      </div>
      {planes.isError && <Alerta tipo="error">No se pudieron cargar los planes.</Alerta>}
      {planes.isLoading && <CargandoFilas />}
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
        {planes.data?.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-[15px] font-semibold">{p.nombre}</h2>
              {p.activo ? <Insignia tono="exito">Disponible</Insignia> : <Insignia>Dado de baja</Insignia>}
            </div>
            <span className="text-[24px] font-semibold tracking-[-0.02em]">{formatearMoneda(p.precioMensual)}<span className="text-[13px] font-normal text-apagado"> por mes</span></span>
            {p.descripcion && <p className="m-0 text-[13px] text-tinta-3">{p.descripcion}</p>}
            <span className="text-[12px] text-apagado">{p.distribuidoras} {p.distribuidoras === 1 ? 'distribuidora' : 'distribuidoras'} con este plan</span>
            <div className="mt-1">
              <Boton variante="secundario" className="h-8 px-3" onClick={() => setEditando(p)} aria-label={`Editar el plan ${p.nombre}`}>
                Editar
              </Boton>
            </div>
          </li>
        ))}
      </ul>
      {planes.data && planes.data.length === 0 && <EstadoVacio icono="cobranzas" titulo="Todavía no hay planes">Creá el primero para poder asignárselo a una distribuidora.</EstadoVacio>}
      {editando && <PlanFormulario plan={editando === 'nuevo' ? undefined : editando} onCerrar={() => setEditando(null)} />}
    </>
  );
}
