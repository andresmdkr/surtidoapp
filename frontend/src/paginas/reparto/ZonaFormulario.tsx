import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { crearZona, editarZona, type Zona } from '../../api/zonas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { DiasSelector } from '../../componentes/DiasSelector';
import { Modal } from '../../componentes/Modal';
import { describirDias } from '../../utilidades/dias';

interface Props {
  /** Si se indica, se edita; si no, se crea una zona nueva. */
  zona?: Zona | undefined;
  onCerrar: () => void;
  onGuardada: (zona: Zona) => void;
}

export function ZonaFormulario({ zona, onCerrar, onGuardada }: Props) {
  const cliente = useQueryClient();
  const [nombre, setNombre] = useState(zona?.nombre ?? '');
  const [dias, setDias] = useState<number[]>(zona?.diasEntrega ?? []);
  const [errores, setErrores] = useState<{ nombre?: string; dias?: string; general?: string }>({});

  const guardar = useMutation({
    mutationFn: () => (zona ? editarZona(zona.id, { nombre: nombre.trim(), diasEntrega: dias }) : crearZona({ nombre: nombre.trim(), diasEntrega: dias })),
    onSuccess: async (guardada) => {
      await Promise.all(['zonas', 'comercios', 'comercio'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      onGuardada(guardada);
    },
    onError: (error) => {
      if (error instanceof ErrorApi && error.codigo === 'NOMBRE_EN_USO') return setErrores({ nombre: 'Ya existe una zona con ese nombre' });
      setErrores({ general: error instanceof ErrorApi ? error.message : 'No se pudo guardar la zona. Intentá de nuevo.' });
    },
  });

  function enviar(e: FormEvent): void {
    e.preventDefault();
    const nuevos: typeof errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre de la zona';
    if (dias.length === 0) nuevos.dias = 'Elegí al menos un día de entrega';
    setErrores(nuevos);
    if (Object.keys(nuevos).length === 0) guardar.mutate();
  }

  return (
    <Modal titulo={zona ? 'Editar zona' : 'Nueva zona de reparto'} etiqueta="Reparto" onCerrar={onCerrar} ancho={480}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        <Campo etiqueta="Nombre de la zona" value={nombre} onChange={(e) => { setNombre(e.target.value); setErrores((x) => ({ ...x, nombre: undefined })); }} error={errores.nombre} maxLength={60} autoComplete="off" placeholder="Por ejemplo: Capital · Centro" />
        <DiasSelector valor={dias} onCambiar={(d) => { setDias(d); setErrores((x) => ({ ...x, dias: undefined })); }} error={errores.dias} />
        {dias.length > 0 && <p className="m-0 text-[12.5px] text-tinta-3">Se entrega los {describirDias(dias)}.</p>}
        {zona && zona.cantidadComercios > 0 && <Alerta tipo="info">Este cambio afecta la fecha de entrega de {zona.cantidadComercios} {zona.cantidadComercios === 1 ? 'comercio' : 'comercios'}.</Alerta>}
        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardar.isPending}>
            {zona ? 'Guardar cambios' : 'Crear zona'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
