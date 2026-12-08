import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { asignarPreventistaDeZona, listarComercios, listarPreventistas } from '../../api/comercios';
import { listarZonas } from '../../api/zonas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';

/**
 * Asigna el preventista a todos los comercios de una zona de una vez (lo habitual: un preventista atiende zonas enteras).
 * Por defecto solo toma los que todavía no tienen preventista, así no pisa lo asignado a mano; se puede elegir «todos».
 * Un comercio puntual se asigna aparte (en su ficha), sin importar la zona.
 */
export function AsignarPorZona({ onCerrar }: { onCerrar: () => void }) {
  const cliente = useQueryClient();
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas });
  const preventistas = useQuery({ queryKey: ['preventistas'], queryFn: listarPreventistas });
  const [zonaId, setZonaId] = useState('');
  const [preventistaId, setPreventistaId] = useState('');
  const [soloSinPreventista, setSoloSinPreventista] = useState(true);
  const [resultado, setResultado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Cuántos comercios tiene la zona y cuántos no tienen preventista: para saber qué se va a tocar antes de confirmar.
  const total = useQuery({ queryKey: ['comercios', 'por-zona', zonaId, 'todos'], queryFn: () => listarComercios({ zonaId: Number(zonaId), estado: 'activos', limite: 1 }), enabled: zonaId !== '' });
  const sinPreventista = useQuery({ queryKey: ['comercios', 'por-zona', zonaId, 'sin'], queryFn: () => listarComercios({ zonaId: Number(zonaId), preventistaId: 'sin', estado: 'activos', limite: 1 }), enabled: zonaId !== '' });
  const alcanzados = soloSinPreventista ? sinPreventista.data?.total : total.data?.total;
  const quita = preventistaId === 'ninguno';

  const asignar = useMutation({
    mutationFn: () => asignarPreventistaDeZona({ zonaId: Number(zonaId), preventistaId: quita ? null : Number(preventistaId), soloSinPreventista }),
    onSuccess: async (r) => {
      setError(null);
      setResultado(r.asignados === 0 ? `No había comercios para cambiar en ${r.zona}.` : `${quita ? 'Se quitó el preventista de' : 'Se asignaron'} ${r.asignados} ${r.asignados === 1 ? 'comercio' : 'comercios'} de ${r.zona}.`);
      await Promise.all(['comercios', 'preventistas', 'zonas'].map((k) => cliente.invalidateQueries({ queryKey: [k] })));
    },
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo asignar. Intentá de nuevo.'),
  });

  return (
    <Modal titulo="Asignar preventista por zona" etiqueta="Comercios" onCerrar={onCerrar} ancho={520}>
      <div className="flex flex-col gap-4">
        {resultado && <Alerta tipo="exito">{resultado}</Alerta>}
        {error && <Alerta tipo="error">{error}</Alerta>}
        <p className="m-0 text-[13px] text-tinta-3">Elegí una zona y un preventista: todos los comercios de esa zona pasan a su cartera. Para un comercio puntual, entrá a su ficha y elegí el preventista ahí (no depende de la zona).</p>
        <Selector etiqueta="Zona" value={zonaId} onChange={(e) => { setZonaId(e.target.value); setResultado(null); }}>
          <option value="">Elegí una zona</option>
          {zonas.data?.map((z) => (
            <option key={z.id} value={z.id}>
              {z.nombre}
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Preventista" value={preventistaId} onChange={(e) => { setPreventistaId(e.target.value); setResultado(null); }}>
          <option value="">Elegí un preventista</option>
          {preventistas.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre} ({p.comercios} {p.comercios === 1 ? 'comercio' : 'comercios'})
            </option>
          ))}
          <option value="ninguno">Ninguno (quitar el preventista)</option>
        </Selector>
        <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
          <input type="checkbox" checked={soloSinPreventista} onChange={(e) => { setSoloSinPreventista(e.target.checked); setResultado(null); }} className="mt-0.5 size-4" />
          <span>
            <strong>Solo los que todavía no tienen preventista.</strong> Si lo destildás, también se cambian los que ya tenían uno asignado.
          </span>
        </label>
        {zonaId !== '' && alcanzados !== undefined && (
          <p role="status" className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[13px]">
            La zona tiene {total.data?.total ?? 0} {total.data?.total === 1 ? 'comercio' : 'comercios'}; {sinPreventista.data?.total ?? 0} sin preventista. Se {quita ? 'va a quitar el preventista de' : 'van a asignar'} hasta <strong>{alcanzados}</strong>.
          </p>
        )}
        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            {resultado ? 'Cerrar' : 'Cancelar'}
          </Boton>
          <Boton disabled={zonaId === '' || preventistaId === ''} cargando={asignar.isPending} onClick={() => { setResultado(null); asignar.mutate(); }}>
            {quita ? 'Quitar preventista' : 'Asignar'}
          </Boton>
        </div>
      </div>
    </Modal>
  );
}
