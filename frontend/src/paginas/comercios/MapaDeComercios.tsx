import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { fijarSalidaDelReparto, obtenerMapaDeComercios, ubicarPendientes, ubicarSalidaDelReparto, type MapaDeComercios as DatosDelMapa } from '../../api/mapas';
import { listarZonas } from '../../api/zonas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { EnlaceMapa, IconoWhatsapp } from '../../componentes/Contacto';
import { Icono } from '../../componentes/Icono';
import { BOTON_TARJETA, BOTON_TARJETA_PRINCIPAL, TarjetaSobreMapa } from '../../componentes/TarjetaSobreMapa';
import { urlComoLlegar, urlTelefono, urlWhatsapp } from '../../utilidades/contacto';
import { MapaGoogle, type MarcadorMapa } from '../../componentes/MapaGoogle';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { COLOR_DEUDA, COLOR_SALIDA, COLORES_DE_ZONA, iconoDePin } from '../../utilidades/googleMaps';

type ColorearPor = 'zona' | 'deuda';

/** Todos los negocios en un mapa: se filtran por zona y se colorean por zona o por deuda vencida. */
/**
 * Qué comercios no aparecen en el mapa y por qué: los nombra (con un enlace a su ficha) y distingue los que no tienen
 * dirección (hay que cargarla) de los que sí la tienen pero no se encontró (se ubican a mano en su ficha).
 */
function ComerciosSinUbicacion({ total, comercios, puedeGestionar }: { total: number; comercios: DatosDelMapa['sinUbicar']; puedeGestionar: boolean }) {
  const [verTodos, setVerTodos] = useState(false);
  const mostrados = verTodos ? comercios : comercios.slice(0, 5);
  const sinDireccion = comercios.filter((c) => !c.conDireccion).length;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-semibold">
        {total} {total === 1 ? 'comercio no aparece' : 'comercios no aparecen'} en el mapa porque todavía {total === 1 ? 'no tiene' : 'no tienen'} ubicación.
      </span>
      <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
        {mostrados.map((c) => (
          <li key={c.id}>
            <Link to={`/comercios/${c.id}`} className="font-semibold text-inherit underline underline-offset-2">
              {c.nombre}
            </Link>
            {!c.conDireccion && <span className="ml-1 text-[12px] opacity-80">(sin dirección)</span>}
          </li>
        ))}
        {comercios.length > 5 && (
          <li>
            <button type="button" onClick={() => setVerTodos((v) => !v)} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-inherit underline underline-offset-2">
              {verTodos ? 'Ver menos' : `y ${comercios.length - 5} más`}
            </button>
          </li>
        )}
      </ul>
      <span className="text-[12px] opacity-90">
        {puedeGestionar
          ? sinDireccion > 0
            ? 'A los que no tienen dirección cargásela en su ficha; al resto podés ubicarlos automáticamente o arrastrando el pin a mano.'
            : 'Podés ubicarlos automáticamente por su dirección o arrastrando el pin a mano en su ficha.'
          : 'Pedile al administrador que los ubique.'}
      </span>
    </div>
  );
}

export function MapaDeComercios({ selector }: { selector: ReactNode }) {
  const { tiene, perfil } = useAuth();
  const cliente = useQueryClient();
  const puedeGestionar = tiene('comercios:gestionar');
  const mapa = useQuery({ queryKey: ['comercios', 'mapa'], queryFn: obtenerMapaDeComercios });
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas, staleTime: 300_000 });
  const [zonaId, setZonaId] = useState('');
  const [colorearPor, setColorearPor] = useState<ColorearPor>('zona');
  const [elegido, setElegido] = useState<number | null>(null);
  const [fijandoSalida, setFijandoSalida] = useState(false);
  // El punto de salida se toca poco: queda plegado una vez cargado y se abre solo cuando falta.
  const [salidaAbierta, setSalidaAbierta] = useState<boolean | null>(null);
  const [confirmandoSalida, setConfirmandoSalida] = useState(false);
  // Dirección del depósito si es distinta del domicilio comercial (null = todavía no se tocó el campo).
  const [direccionDeposito, setDireccionDeposito] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso' | 'error'; texto: string } | null>(null);

  const refrescar = (): Promise<void> => cliente.invalidateQueries({ queryKey: ['comercios'] });
  const alFallar = (e: unknown): void => setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo completar la acción. Intentá de nuevo.' });

  const ubicar = useMutation({
    mutationFn: ubicarPendientes,
    onSuccess: async (r) => {
      const partes = [`Ubicamos ${r.ubicados} ${r.ubicados === 1 ? 'comercio' : 'comercios'}.`];
      if (r.noEncontrados > 0) partes.push(`${r.noEncontrados} no se encontraron por su dirección: ubicalos a mano desde su ficha.`);
      if (r.sinDireccion > 0) partes.push(`${r.sinDireccion} no tienen dirección cargada.`);
      if (r.restantes > 0) partes.push(`Quedan ${r.restantes} por ubicar: repetí el paso.`);
      setAviso({ tipo: r.noEncontrados > 0 || r.sinDireccion > 0 || r.restantes > 0 ? 'aviso' : 'exito', texto: partes.join(' ') });
      await refrescar();
    },
    onError: alFallar,
  });
  const fijarSalida = useMutation({
    mutationFn: fijarSalidaDelReparto,
    onSuccess: async () => {
      setFijandoSalida(false);
      setAviso({ tipo: 'exito', texto: 'Guardamos el punto de salida del reparto.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const ubicarSalida = useMutation({
    mutationFn: (direccion?: string) => ubicarSalidaDelReparto(direccion),
    onSuccess: async () => {
      setAviso({ tipo: 'exito', texto: 'Ubicamos el depósito por el domicilio de la distribuidora.' });
      await refrescar();
    },
    onError: alFallar,
  });

  const colorDeZona = useMemo(() => {
    const mapaColores = new Map<number, string>();
    (zonas.data ?? []).forEach((z, i) => mapaColores.set(z.id, COLORES_DE_ZONA[i % COLORES_DE_ZONA.length]!));
    return mapaColores;
  }, [zonas.data]);
  const hayDatosDeDeuda = mapa.data?.comercios.some((c) => c.deudaVencida !== undefined) ?? false;

  const visibles = useMemo(() => (mapa.data?.comercios ?? []).filter((c) => !zonaId || (zonaId === 'sin' ? c.zona === null : c.zona?.id === Number(zonaId))), [mapa.data, zonaId]);
  const marcadores: MarcadorMapa[] = visibles.map((c) => ({
    id: c.id,
    latitud: c.ubicacion.latitud,
    longitud: c.ubicacion.longitud,
    titulo: c.nombre,
    color: colorearPor === 'deuda' ? (c.deudaVencida ? COLOR_DEUDA : '#16a34a') : (c.zona ? (colorDeZona.get(c.zona.id) ?? '#1f5bea') : '#6b7280'),
  }));
  const comercioElegido = visibles.find((c) => c.id === elegido) ?? null;
  const salida = mapa.data?.salida ?? null;
  const salidaVisible = salidaAbierta ?? !salida;
  const direccionEscrita = (direccionDeposito ?? mapa.data?.domicilioDeposito ?? '').trim();
  const direccionDeBusqueda = direccionEscrita || mapa.data?.domicilio || '';
  const buscarDeposito = (): void => ubicarSalida.mutate(direccionEscrita);

  return (
    <>
      <Encabezado titulo={perfil?.rol === 'preventista' ? 'Mi cartera' : 'Comercios'} subtitulo={mapa.data ? `${mapa.data.comercios.length} ${mapa.data.comercios.length === 1 ? 'comercio' : 'comercios'} en el mapa.` : 'Todos los negocios en un mapa.'} />
      {selector}

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}
      {mapa.isError && <Alerta tipo="error">No se pudo cargar el mapa de comercios. Revisá tu conexión e intentá de nuevo.</Alerta>}

      {mapa.data && mapa.data.sinUbicacion > 0 && (
        <Alerta
          tipo="aviso"
          accion={
            puedeGestionar ? (
              <Boton variante="secundario" cargando={ubicar.isPending} onClick={() => ubicar.mutate()}>
                Ubicar automáticamente
              </Boton>
            ) : undefined
          }
        >
          <ComerciosSinUbicacion total={mapa.data.sinUbicacion} comercios={mapa.data.sinUbicar} puedeGestionar={puedeGestionar} />
        </Alerta>
      )}

      <div className="grid grid-cols-2 items-end gap-3 lg:flex lg:flex-wrap">
        <div className="lg:w-[200px]">
          <Selector etiqueta="Zona" value={zonaId} onChange={(e) => setZonaId(e.target.value)}>
            <option value="">Todas las zonas</option>
            {zonas.data?.map((z) => (
              <option key={z.id} value={z.id}>
                {z.nombre}
              </option>
            ))}
            <option value="sin">Sin zona</option>
          </Selector>
        </div>
        {hayDatosDeDeuda && (
          <div className="lg:w-[200px]">
            <Selector etiqueta="Colorear por" value={colorearPor} onChange={(e) => setColorearPor(e.target.value as ColorearPor)}>
              <option value="zona">Zona</option>
              <option value="deuda">Deuda vencida</option>
            </Selector>
          </div>
        )}
      </div>

      <div className="relative">
        <MapaGoogle
          agrupar
          marcadores={marcadores}
          salida={salida}
          alto="h-[62dvh] min-h-[360px] lg:h-[520px]"
          seleccionado={elegido}
          onSeleccionar={(id) => setElegido(Number(id))}
          salidaArrastrable={puedeGestionar}
          onMoverSalida={(lat, lng) => fijarSalida.mutate({ latitud: lat, longitud: lng })}
          onTocarMapa={(lat, lng) => {
            if (fijandoSalida) fijarSalida.mutate({ latitud: lat, longitud: lng });
            else setElegido(null);
          }}
        />
        {comercioElegido && (
          <TarjetaSobreMapa
            etiqueta="Comercio elegido"
            titulo={comercioElegido.nombre}
            subtitulo={
              <>
                {comercioElegido.zona?.nombre ?? 'Sin zona'}
                {comercioElegido.deudaVencida && <span className="font-semibold text-error"> · Deuda vencida</span>}
              </>
            }
            onCerrar={() => setElegido(null)}
          >
            {comercioElegido.direccion && <EnlaceMapa discreto direccion={comercioElegido.direccion} />}
            <div className="flex gap-2">
              <a href={urlComoLlegar(comercioElegido.ubicacion.latitud, comercioElegido.ubicacion.longitud)} target="_blank" rel="noopener noreferrer" aria-label={`Cómo llegar a ${comercioElegido.nombre}`} className={BOTON_TARJETA_PRINCIPAL}>
                Cómo llegar
              </a>
              <Link to={`/comercios/${comercioElegido.id}`} aria-label="Ver ficha →" className={`${BOTON_TARJETA} flex-1`}>
                Ver ficha
              </Link>
              {comercioElegido.telefono && urlWhatsapp(comercioElegido.telefono) && (
                <a href={urlWhatsapp(comercioElegido.telefono)!} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp con ${comercioElegido.nombre}`} className={BOTON_TARJETA}>
                  <IconoWhatsapp tamano={20} />
                </a>
              )}
              {comercioElegido.telefono && (
                <a href={urlTelefono(comercioElegido.telefono)} aria-label={`Llamar a ${comercioElegido.nombre}`} className={BOTON_TARJETA}>
                  <Icono nombre="telefono" tamano={18} grosor={2} />
                </a>
              )}
            </div>
          </TarjetaSobreMapa>
        )}
      </div>

      <ul aria-label="Referencias del mapa" className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-[12.5px] text-tinta-3">
        {colorearPor === 'zona'
          ? (zonas.data ?? []).map((z) => (
              <li key={z.id} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-full" style={{ background: colorDeZona.get(z.id) }} />
                {z.nombre}
              </li>
            ))
          : [['#dc2626', 'Con deuda vencida'], ['#16a34a', 'Al día']].map(([color, texto]) => (
              <li key={texto} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-full" style={{ background: color }} />
                {texto}
              </li>
            ))}
        <li className="flex items-center gap-1.5">
          <img src={iconoDePin(COLOR_SALIDA, undefined, 1, 'deposito').url} alt="" className="h-5 w-4" />
          Depósito (salida del reparto)
        </li>
      </ul>

      {puedeGestionar && (
        <section aria-label="Punto de salida del reparto" className="flex flex-col rounded-tarjeta bg-suave-2 p-4 text-[13.5px] lg:border lg:border-linea lg:bg-transparent">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src={iconoDePin(COLOR_SALIDA, undefined, 1, 'deposito').url} alt="" className="h-6 w-5 shrink-0" />
              <div className="flex min-w-0 flex-col">
                <h2 className="m-0 text-[14.5px] font-semibold">Punto de salida del reparto</h2>
                <p className="m-0 truncate text-[12.5px] text-apagado">
                  {salida ? ((mapa.data?.domicilioDeposito ?? mapa.data?.domicilio) ? `Depósito ubicado · ${mapa.data?.domicilioDeposito ?? mapa.data?.domicilio}` : 'Depósito ubicado') : 'Todavía no está indicado'}
                </p>
              </div>
            </div>
            <Boton variante={salida ? 'fantasma' : 'secundario'} className="shrink-0" aria-expanded={salidaVisible} aria-controls="opciones-salida" onClick={() => setSalidaAbierta(!salidaVisible)}>
              {salidaVisible ? 'Cerrar' : salida ? 'Cambiar' : 'Indicar'}
            </Boton>
          </div>
          {salidaVisible && (
            <div id="opciones-salida" className="anim-entra mt-3 flex flex-col gap-3 border-t border-linea pt-3">
              <p className="m-0 text-tinta-3">
                {salida
                  ? 'El depósito (el pin negro) es desde donde se arma el recorrido de los repartidores. Podés arrastrarlo en el mapa para corregirlo o cambiarlo con estas opciones.'
                  : 'Sin este punto, el recorrido se arma desde la primera parada. Indicalo con alguna de estas opciones o arrastrando el pin negro cuando aparezca.'}
              </p>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-tinta-2">
                Dirección del depósito
                <input
                  value={direccionDeposito ?? mapa.data?.domicilioDeposito ?? ''}
                  onChange={(e) => setDireccionDeposito(e.target.value)}
                  maxLength={200}
                  placeholder="Si es distinta del domicilio comercial"
                  className="h-11 w-full rounded-chico border border-borde bg-superficie px-3 text-[15px] font-normal text-tinta focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]"
                />
              </label>
              <p className="m-0 rounded-chico bg-superficie px-3 py-2 text-tinta-2">
                <strong>Domicilio comercial de la distribuidora:</strong> {mapa.data?.domicilio ?? 'todavía no está cargado'}. Si dejás vacía la dirección del depósito, se usa este domicilio.{' '}
                {tiene('facturas:ver_todas') ? (
                  <>
                    Se carga en{' '}
                    <Link to="/facturacion" className="font-semibold">
                      Facturación → Datos del emisor
                    </Link>
                    .
                  </>
                ) : (
                  'Se carga en Facturación → Datos del emisor.'
                )}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Boton
                  variante="secundario"
                  cargando={ubicarSalida.isPending}
                  disabled={!direccionDeBusqueda}
                  title={direccionDeBusqueda ? undefined : 'Escribí la dirección del depósito o cargá el domicilio comercial'}
                  onClick={() => (salida ? setConfirmandoSalida(true) : buscarDeposito())}
                >
                  <Icono nombre="ubicacion" tamano={16} />
                  {direccionEscrita ? 'Buscar esta dirección' : 'Buscar por el domicilio comercial'}
                </Boton>
                <Boton variante={fijandoSalida ? 'primario' : 'secundario'} onClick={() => setFijandoSalida((v) => !v)}>
                  {fijandoSalida ? 'Tocá el mapa para fijarlo (cancelar)' : 'Fijarlo tocando el mapa'}
                </Boton>
              </div>
            </div>
          )}
        </section>
      )}

      {confirmandoSalida && (
        <Modal titulo="¿Ubicar el depósito por el domicilio?" onCerrar={() => setConfirmandoSalida(false)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            Se va a buscar en el mapa {direccionEscrita ? 'la dirección del depósito' : 'el domicilio comercial de la distribuidora'} ({direccionDeBusqueda}) y el depósito pasa a ese punto. <strong>El punto de salida actual, o el que corregiste a mano, se reemplaza</strong> y cambia desde dónde se arman los recorridos.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Boton variante="secundario" onClick={() => setConfirmandoSalida(false)}>
              No, dejarlo como está
            </Boton>
            <Boton
              cargando={ubicarSalida.isPending}
              onClick={() => {
                setConfirmandoSalida(false);
                buscarDeposito();
              }}
            >
              Sí, ubicarlo
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
