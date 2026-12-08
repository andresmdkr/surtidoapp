import { MarkerClusterer } from '@googlemaps/markerclusterer';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { obtenerConfigMapas } from '../api/mapas';
import { useEsMovil } from '../utilidades/useEsMovil';
import { cargarGoogleMaps, COLOR_SALIDA, estiloSegunZoom, iconoDeGrupo, iconoDePin, type GMapa, type GMarcador, type GoogleMapsApi, type SimboloDePin } from '../utilidades/googleMaps';
import { Alerta } from './Alerta';

export interface MarcadorMapa {
  id: string | number;
  latitud: number;
  longitud: number;
  titulo: string;
  /** Color del pin (hexadecimal). */
  color?: string;
  /** Texto corto dentro del pin (por ejemplo, el número de parada). */
  glifo?: string;
  /** Se puede arrastrar para corregir su lugar. */
  arrastrable?: boolean;
}

interface Props {
  marcadores: MarcadorMapa[];
  /** Punto de salida (el depósito): se muestra aparte, en negro. */
  salida?: { latitud: number; longitud: number } | null;
  /** Alto del mapa (clases de Tailwind). */
  alto?: string;
  seleccionado?: string | number | null;
  onSeleccionar?: (id: string | number) => void;
  /** Al soltar un pin arrastrable (o el de salida si se indica `salidaArrastrable`). */
  onMover?: (id: string | number, latitud: number, longitud: number) => void;
  salidaArrastrable?: boolean;
  onMoverSalida?: (latitud: number, longitud: number) => void;
  /** Al tocar un punto vacío del mapa. */
  onTocarMapa?: (latitud: number, longitud: number) => void;
  /** Junta los pines cercanos en uno solo con la cantidad (para mapas con muchos comercios). */
  agrupar?: boolean;
}

const SAN_JUAN = { lat: -31.5375, lng: -68.5364 };

/**
 * Mapa de Google con pines. La clave del navegador la entrega el servidor (variable GOOGLE_MAPS_API_KEY). Sin clave, o si
 * Google la rechaza, muestra un aviso claro: el resto de la pantalla (listas) sigue funcionando.
 */
export function MapaGoogle({ marcadores, salida, alto = 'h-[360px]', seleccionado, onSeleccionar, onMover, salidaArrastrable, onMoverSalida, onTocarMapa, agrupar = false }: Props) {
  const config = useQuery({ queryKey: ['config-mapas'], queryFn: obtenerConfigMapas, staleTime: Infinity });
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<GMapa | null>(null);
  const pines = useRef<GMarcador[]>([]);
  const agrupador = useRef<MarkerClusterer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  // En el celular el mapa arranca «bloqueado»: el dedo pasa de largo y la pantalla se desplaza. Se toca para activarlo.
  const esMovil = useEsMovil();
  const [activo, setActivo] = useState(false);
  // Para no volver a encuadrar todo el mapa cuando solo cambia el pin elegido.
  const encuadre = useRef<{ firma: string; seleccion: string | number | null; posiciones: Map<string, string> }>({ firma: '', seleccion: null, posiciones: new Map() });
  // Los manejadores se leen siempre en su versión más reciente sin rearmar el mapa.
  const manejadores = useRef({ onSeleccionar, onMover, onMoverSalida, onTocarMapa });
  useEffect(() => {
    manejadores.current = { onSeleccionar, onMover, onMoverSalida, onTocarMapa };
  });

  const clave = config.data?.claveGoogleMaps ?? null;

  // El mapa se crea una sola vez, cuando hay clave y el script cargó.
  useEffect(() => {
    if (!clave || !contenedor.current) return;
    let cancelado = false;
    cargarGoogleMaps(clave)
      .then((api) => {
        if (cancelado || !contenedor.current) return;
        mapa.current = new api.maps.Map(contenedor.current, {
          center: SAN_JUAN,
          zoom: 12,
          styles: estiloSegunZoom(12), // mapa simple: sin plazas, locales ni estaciones
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          gestureHandling: 'greedy',
        });
        // Los lugares de interés solo aparecen si se acerca muchísimo.
        const mapaCreado = mapa.current;
        let simple = true;
        mapaCreado.addListener('zoom_changed', () => {
          const debeSerSimple = estiloSegunZoom(mapaCreado.getZoom()).length > 0;
          if (debeSerSimple !== simple) {
            simple = debeSerSimple;
            mapaCreado.setOptions({ styles: estiloSegunZoom(mapaCreado.getZoom()) });
          }
        });
        mapa.current.addListener('click', (e) => {
          if (e.latLng) manejadores.current.onTocarMapa?.(e.latLng.lat(), e.latLng.lng());
        });
        setListo(true);
      })
      .catch((e: unknown) => {
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudo cargar el mapa.');
      });
    return () => {
      cancelado = true;
    };
  }, [clave]);

  // Los pines se rearman cuando cambian los datos.
  useEffect(() => {
    const api = window.google as GoogleMapsApi | undefined;
    if (!listo || !mapa.current || !api?.maps) return;
    agrupador.current?.clearMarkers();
    (agrupador.current as unknown as { setMap(m: null): void } | null)?.setMap(null);
    agrupador.current = null;
    for (const p of pines.current) p.setMap(null);
    pines.current = [];
    const limites = new api.maps.LatLngBounds();
    let cantidad = 0;
    // El color de cada pin, para pintar los grupos con los colores de las zonas que juntan.
    const colores = new Map<unknown, string>();
    const agregar = (opciones: { id: string | number | null; punto: { lat: number; lng: number }; titulo: string; color: string; glifo?: string; simbolo?: SimboloDePin; arrastrable?: boolean; escala?: number }): void => {
      const icono = iconoDePin(opciones.color, opciones.glifo, opciones.escala ?? 1, opciones.simbolo);
      const marcador = new api.maps.Marker({
        map: agrupar && opciones.id !== null ? null : mapa.current,
        position: opciones.punto,
        title: opciones.titulo,
        draggable: Boolean(opciones.arrastrable),
        icon: { url: icono.url, scaledSize: new api.maps.Size(icono.ancho, icono.alto), anchor: new api.maps.Point(icono.anclaX, icono.anclaY) },
      });
      colores.set(marcador, opciones.color);
      marcador.addListener('click', () => {
        if (opciones.id !== null) manejadores.current.onSeleccionar?.(opciones.id);
      });
      if (opciones.arrastrable) {
        marcador.addListener('dragend', () => {
          const pos = marcador.getPosition();
          if (!pos) return;
          if (opciones.id === null) manejadores.current.onMoverSalida?.(pos.lat(), pos.lng());
          else manejadores.current.onMover?.(opciones.id, pos.lat(), pos.lng());
        });
      }
      pines.current.push(marcador);
      limites.extend(opciones.punto);
      cantidad++;
    };
    for (const m of marcadores) {
      agregar({ id: m.id, punto: { lat: m.latitud, lng: m.longitud }, titulo: m.titulo, color: m.color ?? '#1f5bea', ...(m.glifo ? { glifo: m.glifo } : { simbolo: 'comercio' as const }), arrastrable: m.arrastrable ?? false, escala: seleccionado === m.id ? 1.3 : 1 });
    }
    if (salida) agregar({ id: null, punto: { lat: salida.latitud, lng: salida.longitud }, titulo: 'Salida del reparto (depósito)', color: COLOR_SALIDA, simbolo: 'deposito', arrastrable: Boolean(salidaArrastrable) });
    if (agrupar && mapa.current) {
      // Los comercios se agrupan; el depósito (id nulo) queda siempre suelto.
      const sueltos = pines.current.filter((_, i) => i < marcadores.length);
      agrupador.current = new MarkerClusterer({
        map: mapa.current as never,
        markers: sueltos as never,
        renderer: {
          // El grupo se pinta con los colores de las zonas que junta, en proporción; si son todos de la misma zona, de un solo color.
          render: ({ count, position, markers }) => {
            const cuenta = new Map<string, number>();
            for (const m of markers ?? []) {
              const color = colores.get(m) ?? '#1f5bea';
              cuenta.set(color, (cuenta.get(color) ?? 0) + 1);
            }
            const total = [...cuenta.values()].reduce((x, y) => x + y, 0) || count;
            const icono = iconoDeGrupo(cuenta.size > 0 ? [...cuenta] : [['#1f5bea', count]], total);
            return new api.maps.Marker({
              position: position as never,
              zIndex: 1000 + count,
              title: `${count} comercios`,
              icon: { url: icono.url, scaledSize: new api.maps.Size(icono.tamano, icono.tamano), anchor: new api.maps.Point(icono.tamano / 2, icono.tamano / 2) },
            }) as never;
          },
        },
      });
    }
    const firma = `${marcadores.map((m) => m.id).join(',')}|${salida ? 's' : ''}`;
    const previo = encuadre.current;
    // Dónde está cada pin: si uno cambió de lugar (se volvió a ubicar, se corrigió), el mapa lo sigue para que se vea el pin nuevo.
    const posiciones = new Map<string, string>(marcadores.map((m) => [String(m.id), `${m.latitud.toFixed(6)},${m.longitud.toFixed(6)}`]));
    if (salida) posiciones.set('salida', `${salida.latitud.toFixed(6)},${salida.longitud.toFixed(6)}`);
    const movido = [...posiciones].find(([id, pos]) => previo.posiciones.has(id) && previo.posiciones.get(id) !== pos);
    encuadre.current = { firma, seleccion: seleccionado ?? null, posiciones };
    const elegido = seleccionado == null ? undefined : marcadores.find((m) => m.id === seleccionado);
    if (elegido && previo.seleccion !== seleccionado) {
      // Se eligió un comercio: el mapa se acerca a su ubicación.
      mapa.current.panTo({ lat: elegido.latitud, lng: elegido.longitud });
      if ((mapa.current.getZoom() ?? 0) < 15) mapa.current.setZoom(15);
    } else if (firma === previo.firma && movido) {
      const [lat, lng] = movido[1].split(',').map(Number) as [number, number];
      mapa.current.panTo({ lat, lng });
      if ((mapa.current.getZoom() ?? 0) < 15) mapa.current.setZoom(15);
    } else if (firma !== previo.firma || (seleccionado == null && previo.seleccion !== null)) {
      // Cambiaron los pines (o se soltó la selección): se encuadra todo.
      if (cantidad === 1) {
        const unico = marcadores[0] ? { lat: marcadores[0].latitud, lng: marcadores[0].longitud } : salida ? { lat: salida.latitud, lng: salida.longitud } : SAN_JUAN;
        mapa.current.setCenter(unico);
        mapa.current.setZoom(15);
      } else if (cantidad > 1) {
        mapa.current.fitBounds(limites, 48);
      }
    }
  }, [listo, marcadores, salida, seleccionado, salidaArrastrable, agrupar]);

  if (config.isLoading) return <div className={`${alto} w-full animate-pulse rounded-tarjeta bg-suave`} aria-label="Cargando el mapa" />;
  if (!clave) {
    return (
      <Alerta tipo="aviso">
        <strong>El mapa todavía no está configurado.</strong> Falta cargar la clave de Google Maps en el servidor (variable <code>GOOGLE_MAPS_API_KEY</code>). Mientras tanto podés trabajar con las listas.
      </Alerta>
    );
  }
  if (error) return <Alerta tipo="error">{error}</Alerta>;
  const bloqueado = esMovil && !activo;
  return (
    <div className={`relative ${alto} w-full overflow-hidden rounded-tarjeta border border-linea bg-suave`}>
      <div ref={contenedor} role="application" aria-label="Mapa" className="size-full" />
      {bloqueado && (
        <button
          type="button"
          onClick={() => setActivo(true)}
          aria-label="Activar el mapa para moverlo y acercarlo"
          className="absolute inset-0 flex cursor-pointer items-end justify-center border-0 bg-transparent p-3"
        >
          <span className="rounded-full bg-tinta/80 px-4 py-2 text-[13.5px] font-semibold text-white shadow-suave">Tocá para mover el mapa</span>
        </button>
      )}
      {esMovil && activo && (
        <button
          type="button"
          onClick={() => setActivo(false)}
          className="absolute top-2.5 left-2.5 flex h-10 cursor-pointer items-center rounded-full border border-borde bg-superficie px-4 text-[13.5px] font-semibold text-tinta shadow-suave"
        >
          Listo
        </button>
      )}
    </div>
  );
}
