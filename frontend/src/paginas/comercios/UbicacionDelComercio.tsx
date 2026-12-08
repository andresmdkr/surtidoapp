import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import type { Comercio } from '../../api/comercios';
import { fijarUbicacionDeComercio, ubicarComercio } from '../../api/mapas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Modal } from '../../componentes/Modal';
import { MapaGoogle } from '../../componentes/MapaGoogle';
import { Icono } from '../../componentes/Icono';
import { BOTON_TARJETA, BOTON_TARJETA_PRINCIPAL, TarjetaSobreMapa } from '../../componentes/TarjetaSobreMapa';
import { urlComoLlegar, urlVerPunto } from '../../utilidades/contacto';

/** Dónde está el comercio en el mapa. Quien administra puede buscarlo por la dirección o corregir el pin arrastrándolo. */
export function UbicacionDelComercio({ comercio, puedeEditar }: { comercio: Comercio; puedeEditar: boolean }) {
  const cliente = useQueryClient();
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const ubicacion = comercio.ubicacion;
  const [pinAbierto, setPinAbierto] = useState(false);
  const [confirmandoBusqueda, setConfirmandoBusqueda] = useState(false);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState(false);
  // Con el comercio ya ubicado, las formas de cambiar la ubicación quedan plegadas detrás de un solo botón.
  const [cambiando, setCambiando] = useState(false);

  const refrescar = async (): Promise<void> => {
    await Promise.all(['comercio', 'comercios'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const alFallar = (e: unknown): void => setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo guardar la ubicación. Intentá de nuevo.' });

  const buscar = useMutation({
    mutationFn: () => ubicarComercio(comercio.id),
    onSuccess: async () => {
      setAviso({ tipo: 'exito', texto: 'Ubicamos el comercio por su dirección. Si el pin no está bien, arrastralo hasta el lugar correcto.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const fijar = useMutation({
    mutationFn: (punto: { latitud: number; longitud: number } | null) => fijarUbicacionDeComercio(comercio.id, punto),
    onSuccess: async (_r, punto) => {
      setAviso({ tipo: 'exito', texto: punto ? 'Guardamos la ubicación que marcaste.' : 'Quitamos la ubicación del comercio.' });
      await refrescar();
    },
    onError: alFallar,
  });

  return (
    <section aria-label="Ubicación en el mapa" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 p-5 lg:border lg:border-linea lg:bg-transparent">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-[15px] font-semibold">Ubicación en el mapa</h2>
        {ubicacion && <span className="text-[12px] text-apagado">{ubicacion.origen === 'manual' ? 'Marcada a mano' : 'Buscada por la dirección'}</span>}
      </div>
      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}
      {!ubicacion && <p className="m-0 text-[13px] text-tinta-3">Este comercio todavía no tiene ubicación{puedeEditar ? ': buscala por la dirección o, si no la encuentra, ubicalo a mano.' : '.'}</p>}
      {ubicacion && (
        <div className="relative">
          <MapaGoogle
            alto="h-[300px] lg:h-[260px]"
            marcadores={[{ id: comercio.id, latitud: ubicacion.latitud, longitud: ubicacion.longitud, titulo: comercio.nombre, arrastrable: puedeEditar }]}
            seleccionado={pinAbierto ? comercio.id : null}
            onSeleccionar={() => setPinAbierto(true)}
            onTocarMapa={() => setPinAbierto(false)}
            onMover={(_id, lat, lng) => fijar.mutate({ latitud: lat, longitud: lng })}
          />
          {pinAbierto && (
            <TarjetaSobreMapa etiqueta="Comercio en el mapa" titulo={comercio.nombre} subtitulo={comercio.direccion} onCerrar={() => setPinAbierto(false)}>
              <div className="flex gap-2">
                <a href={urlComoLlegar(ubicacion.latitud, ubicacion.longitud)} target="_blank" rel="noopener noreferrer" aria-label={`Cómo llegar a ${comercio.nombre}`} className={BOTON_TARJETA_PRINCIPAL}>
                  <Icono nombre="flecha" tamano={16} grosor={2.2} />
                  Cómo llegar
                </a>
                <a href={urlVerPunto(ubicacion.latitud, ubicacion.longitud)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${comercio.nombre} en Google Maps`} className={`${BOTON_TARJETA} flex-1`}>
                  <Icono nombre="ubicacion" tamano={16} grosor={2} />
                  Ver en Maps
                </a>
              </div>
            </TarjetaSobreMapa>
          )}
        </div>
      )}
      {!ubicacion && puedeEditar && (
        <MapaGoogle alto="h-[260px]" marcadores={[]} onTocarMapa={(lat, lng) => fijar.mutate({ latitud: lat, longitud: lng })} />
      )}
      {puedeEditar && !ubicacion && (
        <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" cargando={buscar.isPending} disabled={!comercio.direccion} title={comercio.direccion ? undefined : 'Cargá primero la dirección del comercio'} onClick={() => buscar.mutate()}>
            Buscar por la dirección
          </Boton>
          <span className="self-center text-[12.5px] text-apagado">O tocá el mapa para marcar el lugar.</span>
        </div>
      )}
      {puedeEditar && ubicacion && (
        <div className="flex flex-col gap-2">
          <Boton variante="secundario" aria-expanded={cambiando} aria-controls="opciones-de-ubicacion" className="self-start" onClick={() => setCambiando((v) => !v)}>
            <Icono nombre="ubicacion" tamano={16} grosor={2} />
            Cambiar ubicación en el mapa
            <Icono nombre="derecha" tamano={14} grosor={2.4} className={`transition-transform duration-200 ${cambiando ? '-rotate-90' : 'rotate-90'}`} />
          </Boton>
          {cambiando && (
            <div id="opciones-de-ubicacion" className="anim-entra flex flex-col gap-2 rounded-chico bg-superficie p-3 lg:border lg:border-linea">
              <p className="m-0 text-[12.5px] text-apagado">Podés arrastrar el pin hasta el lugar correcto, o elegir una de estas opciones:</p>
              <div className="flex flex-wrap gap-2">
                <Boton variante="secundario" cargando={buscar.isPending} disabled={!comercio.direccion} title={comercio.direccion ? undefined : 'Cargá primero la dirección del comercio'} onClick={() => setConfirmandoBusqueda(true)}>
                  Buscar de nuevo por la dirección
                </Boton>
                <Boton variante="fantasma" className="text-error! hover:bg-error-fondo!" onClick={() => setConfirmandoQuitar(true)}>
                  Quitar ubicación
                </Boton>
              </div>
            </div>
          )}
        </div>
      )}
      {confirmandoQuitar && (
        <Modal titulo="¿Quitar la ubicación?" etiqueta={comercio.nombre} onCerrar={() => setConfirmandoQuitar(false)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            El comercio deja de aparecer en el mapa y <strong>no entra en los recorridos de reparto</strong> hasta que lo vuelvas a ubicar. Después podés buscarlo de nuevo por la dirección o marcarlo a mano.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Boton variante="secundario" onClick={() => setConfirmandoQuitar(false)}>
              No, dejarla
            </Boton>
            <Boton
              className="bg-error hover:bg-[#c93a3f]"
              cargando={fijar.isPending}
              onClick={() => {
                setConfirmandoQuitar(false);
                setCambiando(false);
                fijar.mutate(null);
              }}
            >
              Sí, quitarla
            </Boton>
          </div>
        </Modal>
      )}
      {confirmandoBusqueda && (
        <Modal titulo="¿Buscar de nuevo por la dirección?" etiqueta={comercio.nombre} onCerrar={() => setConfirmandoBusqueda(false)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            Se vuelve a ubicar el comercio a partir de su dirección{comercio.direccion ? ' (' + comercio.direccion + ')' : ''}. <strong>Si habías corregido el pin a mano, esa corrección se reemplaza.</strong>
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Boton variante="secundario" onClick={() => setConfirmandoBusqueda(false)}>
              No, dejarlo como está
            </Boton>
            <Boton
              cargando={buscar.isPending}
              onClick={() => {
                setConfirmandoBusqueda(false);
                setCambiando(false);
                buscar.mutate();
              }}
            >
              Sí, buscar de nuevo
            </Boton>
          </div>
        </Modal>
      )}
    </section>
  );
}
