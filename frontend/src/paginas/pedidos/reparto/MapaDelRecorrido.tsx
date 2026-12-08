import { Link } from 'react-router';
import type { ParadaDeReparto, Punto } from '../../../api/mapas';
import { EnlaceMapa, IconoWhatsapp } from '../../../componentes/Contacto';
import { Icono } from '../../../componentes/Icono';
import { MapaGoogle, type MarcadorMapa } from '../../../componentes/MapaGoogle';
import { BOTON_TARJETA, BOTON_TARJETA_PRINCIPAL, TarjetaSobreMapa } from '../../../componentes/TarjetaSobreMapa';
import { urlComoLlegar, urlTelefono, urlWhatsapp } from '../../../utilidades/contacto';
import { COLOR_ENTREGADO, COLOR_PENDIENTE } from '../../../utilidades/googleMaps';
import { tieneLugar } from './ordenDeParadas';

const COLOR_PROXIMA = '#d97706';
const COLOR_FUERA = '#9ca3af';

interface Props {
  /** Paradas del recorrido, en orden (la primera es la próxima). */
  recorrido: ParadaDeReparto[];
  /** Las que hoy no se llevan. */
  fuera: ParadaDeReparto[];
  entregadas: ParadaDeReparto[];
  salida: Punto | null;
  elegida: ParadaDeReparto | null;
  onElegir: (pedidoId: number | null) => void;
}

/** El mapa del recorrido (próxima en naranja, el resto en azul, lo entregado en verde) con la tarjeta de la parada tocada. */
export function MapaDelRecorrido({ recorrido, fuera, entregadas, salida, elegida, onElegir }: Props) {
  const marcadores: MarcadorMapa[] = [
    ...recorrido.flatMap((p, i) =>
      tieneLugar(p) ? [{ id: p.pedidoId, latitud: p.comercio.ubicacion.latitud, longitud: p.comercio.ubicacion.longitud, titulo: p.comercio.nombre, color: i === 0 ? COLOR_PROXIMA : COLOR_PENDIENTE, glifo: String(i + 1) }] : [],
    ),
    ...fuera.filter(tieneLugar).map((p) => ({ id: p.pedidoId, latitud: p.comercio.ubicacion.latitud, longitud: p.comercio.ubicacion.longitud, titulo: `${p.comercio.nombre} (no va en este recorrido)`, color: COLOR_FUERA })),
    ...entregadas.filter(tieneLugar).map((p) => ({ id: p.pedidoId, latitud: p.comercio.ubicacion.latitud, longitud: p.comercio.ubicacion.longitud, titulo: `${p.comercio.nombre} (entregado)`, color: COLOR_ENTREGADO, glifo: '✓' })),
  ];
  return (
    <div className="relative">
      <MapaGoogle marcadores={marcadores} salida={salida} alto="h-[40dvh] min-h-[240px] lg:h-[400px]" seleccionado={elegida?.pedidoId ?? null} onSeleccionar={(id) => onElegir(Number(id))} onTocarMapa={() => onElegir(null)} />
      {elegida && (
        <TarjetaSobreMapa
          etiqueta="Comercio elegido"
          titulo={elegida.comercio.nombre}
          subtitulo={<>Pedido #{elegida.numero}{elegida.comercio.zona ? ` · ${elegida.comercio.zona}` : ''}</>}
          onCerrar={() => onElegir(null)}
        >
          {elegida.comercio.direccion && <EnlaceMapa discreto direccion={elegida.comercio.direccion} />}
          <div className="flex gap-2">
            {tieneLugar(elegida) && (
              <a href={urlComoLlegar(elegida.comercio.ubicacion.latitud, elegida.comercio.ubicacion.longitud)} target="_blank" rel="noopener noreferrer" aria-label={`Cómo llegar a ${elegida.comercio.nombre}`} className={BOTON_TARJETA_PRINCIPAL}>
                Cómo llegar
              </a>
            )}
            <Link to={`/pedidos/${elegida.pedidoId}`} aria-label="Ver pedido →" className={`${BOTON_TARJETA} flex-1`}>
              Ver pedido
            </Link>
            {elegida.comercio.telefono && urlWhatsapp(elegida.comercio.telefono) && (
              <a href={urlWhatsapp(elegida.comercio.telefono)!} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp con ${elegida.comercio.nombre}`} className={BOTON_TARJETA}>
                <IconoWhatsapp tamano={20} />
              </a>
            )}
            {elegida.comercio.telefono && (
              <a href={urlTelefono(elegida.comercio.telefono)} aria-label={`Llamar a ${elegida.comercio.nombre}`} className={BOTON_TARJETA}>
                <Icono nombre="telefono" tamano={18} grosor={2} />
              </a>
            )}
          </div>
        </TarjetaSobreMapa>
      )}
    </div>
  );
}
