import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { eliminarZona, listarZonas, type Zona } from '../../api/zonas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { DiasDeEntrega } from '../../componentes/DiasSelector';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { Modal } from '../../componentes/Modal';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { describirDias, describirFechaDeEntrega } from '../../utilidades/dias';
import { RecorridoDelDia } from '../pedidos/RecorridoDelDia';
import { SeguimientoDelReparto } from './SeguimientoDelReparto';
import { ZonaFormulario } from './ZonaFormulario';

const VISTAS = [
  { id: 'zonas', texto: 'Zonas y días' },
  { id: 'recorrido', texto: 'Recorrido del día' },
] as const;

/** Reparto: zonas, días de entrega y próxima entrega de cada una. */
export function RepartoPagina() {
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas });
  const [formulario, setFormulario] = useState<{ zona?: Zona } | null>(null);
  const [aEliminar, setAEliminar] = useState<Zona | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const puedeGestionar = tiene('zonas:gestionar');
  const puedeVerRecorrido = tiene('pedidos:entregar');
  const [vista, setVista] = useState<'zonas' | 'recorrido'>('zonas');

  const eliminar = useMutation({
    mutationFn: (zona: Zona) => eliminarZona(zona.id),
    onSuccess: async (_r, zona) => {
      setAEliminar(null);
      setError(null);
      setAviso(`Eliminamos la zona “${zona.nombre}”.`);
      await cliente.invalidateQueries({ queryKey: ['zonas'] });
    },
    onError: (e) => {
      setAEliminar(null);
      setError(e instanceof ErrorApi ? e.message : 'No se pudo eliminar la zona. Intentá de nuevo.');
    },
  });

  const total = zonas.data?.length ?? 0;
  return (
    <>
      <Encabezado titulo="Reparto" subtitulo={zonas.data ? `${total} ${total === 1 ? 'zona' : 'zonas'} de reparto. Un pedido se entrega el próximo día de reparto de la zona del comercio.` : 'Zonas y días de entrega.'} />

      {puedeVerRecorrido && (
        <Pestanas etiqueta="Vista del reparto" pestanas={VISTAS} activa={vista} onCambiar={setVista} />
      )}

      {vista === 'recorrido' && puedeVerRecorrido ? (
        // Quien coordina (administrador, vendedor) sigue a los repartidores; quien reparte hace su recorrido.
        tiene('pedidos:gestionar') ? <SeguimientoDelReparto /> : <RecorridoDelDia />
      ) : (
        <>
      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}
      {zonas.isError && <Alerta tipo="error">No se pudieron cargar las zonas. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {puedeGestionar && (
        <div>
          <Boton
            onClick={() => {
              setAviso(null);
              setError(null);
              setFormulario({});
            }}
          >
            <Icono nombre="mas" tamano={14} grosor={2.2} />
            Nueva zona
          </Boton>
        </div>
      )}

      {zonas.isLoading && <CargandoFilas filas={4} />}
      {zonas.data && zonas.data.length === 0 && <EstadoVacio icono="reparto" titulo="Todavía no hay zonas de reparto">{puedeGestionar ? 'Creá la primera con el botón “Nueva zona”.' : 'La distribuidora todavía no cargó zonas.'}</EstadoVacio>}

      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2 xl:grid-cols-3">
        {zonas.data?.map((z) => (
          <li key={z.id} className="flex flex-col gap-3.5 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="m-0 truncate text-[15px] font-semibold">{z.nombre}</h2>
                <Link to={`/comercios?zonaId=${z.id}`} className="text-[12.5px]">
                  {z.cantidadComercios} {z.cantidadComercios === 1 ? 'comercio' : 'comercios'}
                </Link>
              </div>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-acento-fondo text-acento">
                <Icono nombre="reparto" tamano={16} />
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <DiasDeEntrega dias={z.diasEntrega} />
              <span className="text-[12.5px] text-tinta-3">{describirDias(z.diasEntrega)}</span>
            </div>
            <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[12.5px] text-tinta-2">
              Próxima entrega: <strong>{describirFechaDeEntrega(z.proximaEntrega)}</strong>
            </p>
            {puedeGestionar && (
              <div className="mt-auto flex gap-2">
                <Boton
                  variante="secundario"
                  className="h-8 px-3"
                  aria-label={`Editar la zona ${z.nombre}`}
                  onClick={() => {
                    setAviso(null);
                    setError(null);
                    setFormulario({ zona: z });
                  }}
                >
                  Editar
                </Boton>
                <Boton
                  variante="fantasma"
                  className="h-8 px-3 text-error hover:bg-error-fondo"
                  disabled={z.cantidadComercios > 0}
                  title={z.cantidadComercios > 0 ? 'Tiene comercios asignados: no se puede eliminar' : undefined}
                  aria-label={`Eliminar la zona ${z.nombre}`}
                  onClick={() => setAEliminar(z)}
                >
                  Eliminar
                </Boton>
              </div>
            )}
          </li>
        ))}
      </ul>

      {formulario && (
        <ZonaFormulario
          zona={formulario.zona}
          onCerrar={() => setFormulario(null)}
          onGuardada={(guardada) => {
            setFormulario(null);
            setAviso(formulario.zona ? `Guardamos los cambios de “${guardada.nombre}”.` : `Creamos la zona “${guardada.nombre}”.`);
          }}
        />
      )}
      {aEliminar && (
        <Modal titulo="¿Eliminar la zona?" etiqueta={aEliminar.nombre} onCerrar={() => setAEliminar(null)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">Se elimina la zona “{aEliminar.nombre}”. Esta acción no se puede deshacer.</p>
          <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
            <Boton variante="secundario" onClick={() => setAEliminar(null)}>
              Cancelar
            </Boton>
            <Boton className="bg-error hover:bg-[#c93a3f]" cargando={eliminar.isPending} onClick={() => eliminar.mutate(aEliminar)}>
              Sí, eliminar
            </Boton>
          </div>
        </Modal>
      )}
        </>
      )}
    </>
  );
}
