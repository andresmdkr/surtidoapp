import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { ETIQUETA_MEDIO } from '../../api/cobranzas';
import { iniciarReparto, obtenerRepartoDelDia, ordenarReparto, pausarReparto, quitarDelRecorrido, terminarReparto, type ParadaDeReparto } from '../../api/mapas';
import { Alerta } from '../../componentes/Alerta';
import { ConsejoUnaVez, NotaChica } from '../../componentes/ConsejoUnaVez';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { describirFechaDeEntrega, hoyArgentina } from '../../utilidades/dias';
import { formatearMoneda } from '../../utilidades/formato';
import { enlacesDeNavegacion, largoDelRecorrido } from '../../utilidades/recorrido';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { useMantenerPantallaEncendida } from '../../utilidades/useMantenerPantalla';
import { useOrdenArrastrable } from '../../utilidades/useOrdenArrastrable';
import { ModalEntrega, type ResultadoEntrega } from './ModalEntrega';
import { ControlesDeOrden, EntregadosDelDia, EstadoDelRecorrido } from './reparto/ControlesDelRecorrido';
import { FilaDeParada } from './reparto/FilaDeParada';
import { MapaDelRecorrido } from './reparto/MapaDelRecorrido';
import { ModalQuitar, ModalTerminar } from './reparto/ModalesDelRecorrido';
import { aplicarOrdenManual, dondeEstoy, intercambiar, sugerir, tieneLugar } from './reparto/ordenDeParadas';
import { PanelDelRecorrido } from './reparto/PanelDelRecorrido';

/** Tiempo que se queda la app en pantalla (con el aviso de «Abriendo Google Maps…») antes de llevar a Google Maps. */
export const DEMORA_MAPAS_MS = 1500;

/** Agrega o saca un elemento de un conjunto (sin tocar el original). */
function alternarEn<T>(conjunto: Set<T>, valor: T): Set<T> {
  const copia = new Set(conjunto);
  if (copia.has(valor)) copia.delete(valor);
  else copia.add(valor);
  return copia;
}

/**
 * Pantalla simple del repartidor: ve lo que tiene para llevar, destilda lo que no va a llevar hoy y toca UN botón:
 * se arma solo el recorrido más corto, se avisa a los comercios y se abre Google Maps para navegar. O elige un único
 * pedido y va directo a su ubicación.
 *
 * Esta pantalla reúne el estado y las acciones; cada parte visible está en `./reparto` (fila, mapa, panel de acciones,
 * controles de orden y confirmaciones) y el cálculo del orden en `./reparto/ordenDeParadas`.
 */
export function RecorridoDelDia() {
  const cliente = useQueryClient();
  const [fecha, setFecha] = useState(hoyArgentina());
  const [omitidos, setOmitidos] = useState<Set<number>>(new Set());
  const [aEntregar, setAEntregar] = useState<ParadaDeReparto | null>(null);
  const [elegido, setElegido] = useState<number | null>(null);
  // Orden armado a mano antes de empezar (null = el sugerido). Vale solo hasta iniciar el recorrido.
  const [ordenManual, setOrdenManual] = useState<number[] | null>(null);
  const [editandoOrden, setEditandoOrden] = useState(false);
  const [abriendoMapas, setAbriendoMapas] = useState(false);
  // Paradas abiertas a mano (la próxima siempre se ve completa) y mapa plegado mientras se navega.
  const [expandidas, setExpandidas] = useState<Set<number>>(new Set());
  const [verMapa, setVerMapa] = useState(false);
  // Orden que la persona acaba de dejar con el recorrido en pausa, hasta que el servidor lo confirme (así la lista no «salta»).
  const [ordenPendiente, setOrdenPendiente] = useState<number[] | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const esMovil = useEsMovil();
  useEffect(() => () => clearTimeout(temporizador.current), []);
  const [terminando, setTerminando] = useState(false);
  const [aQuitar, setAQuitar] = useState<ParadaDeReparto | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso' | 'error'; texto: string } | null>(null);

  const dia = useQuery({ queryKey: ['reparto', fecha], queryFn: () => obtenerRepartoDelDia(fecha), enabled: /^\d{4}-\d{2}-\d{2}$/.test(fecha) });
  const refrescar = async (): Promise<void> => {
    await Promise.all(['reparto', 'pedidos', 'stock'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const alFallar = (e: unknown): void => {
    setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo completar la acción. Intentá de nuevo.' });
    void refrescar();
  };

  const paradas = dia.data?.paradas ?? [];
  const salida = dia.data?.salida ?? null;
  const preparadas = paradas.filter((p) => p.estado === 'preparado');
  const entregadas = paradas.filter((p) => p.estado === 'entregado');
  const enMarcha = preparadas.some((p) => p.salioAReparto);
  const enCamino = preparadas.filter((p) => p.salioAReparto);
  const enPausa = enMarcha && Boolean(dia.data?.enPausa);
  // Con el recorrido en marcha la pantalla no se apaga entre parada y parada.
  useMantenerPantallaEncendida(enMarcha && !enPausa);

  // Las que ya salieron a reparto no se pueden dejar afuera; el resto, según lo que el repartidor destilde.
  const incluidas = preparadas.filter((p) => p.salioAReparto || !omitidos.has(p.pedidoId));
  const fuera = preparadas.filter((p) => !incluidas.includes(p));
  const recorrido = enMarcha
    ? [...incluidas.filter((p) => p.orden !== null).sort((a, b) => (ordenPendiente ? ordenPendiente.indexOf(a.pedidoId) - ordenPendiente.indexOf(b.pedidoId) : a.orden! - b.orden!)), ...sugerir(salida, incluidas.filter((p) => p.orden === null))]
    : aplicarOrdenManual(sugerir(salida, incluidas), ordenManual);
  const sinLugar = recorrido.filter((p) => !tieneLugar(p));
  const conLugar = recorrido.filter(tieneLugar);
  const kilometros = largoDelRecorrido(salida, conLugar.map((p) => ({ id: p.pedidoId, punto: p.comercio.ubicacion })));
  /** Orden actual de las paradas que ya están en camino (las que se pueden reordenar). */
  const ordenEnCamino = recorrido.filter((p) => p.salioAReparto);

  const iniciar = useMutation({
    mutationFn: (pedidoIds: number[]) => iniciarReparto(pedidoIds),
    onSuccess: async (r) => {
      setOrdenManual(null);
      setEditandoOrden(false);
      setVerMapa(false);
      setAviso({ tipo: 'exito', texto: r.avisados > 0 ? `Listo, a repartir. Avisamos a ${r.avisados} ${r.avisados === 1 ? 'comercio' : 'comercios'} que su pedido está en camino; a medida que entregues, le avisamos al siguiente.` : 'Seguís con el recorrido en marcha.' });
      await refrescar();
    },
    onError: alFallar,
  });
  const pausar = useMutation({
    mutationFn: () => pausarReparto(enCamino.map((p) => p.pedidoId)),
    onSuccess: async () => {
      setAviso(null); // el cartel de «recorrido en pausa» de arriba de la lista ya lo explica
      await refrescar();
    },
    onError: alFallar,
  });
  const terminar = useMutation({
    mutationFn: () => terminarReparto(enCamino.map((p) => p.pedidoId)),
    onSuccess: async (r) => {
      setTerminando(false);
      setAviso({ tipo: 'exito', texto: r.detenidos > 0 ? `Terminaste el recorrido. ${r.detenidos} ${r.detenidos === 1 ? 'pedido vuelve' : 'pedidos vuelven'} a «por repartir» y avisamos a sus comercios que el reparto se detuvo.` : 'Terminaste el recorrido.' });
      await refrescar();
    },
    onError: (e) => {
      setTerminando(false);
      alFallar(e);
    },
  });
  const ordenar = useMutation({
    mutationFn: (ids: number[]) => ordenarReparto(ids),
    onSuccess: refrescar,
    onError: alFallar,
    onSettled: () => setOrdenPendiente(null),
  });
  /** Con el recorrido en pausa: se muestra enseguida el orden nuevo y se guarda. */
  const ordenarEnPausa = (ids: number[]): void => {
    setOrdenPendiente(ids);
    ordenar.mutate(ids);
  };
  /** Reordena las paradas que faltan por cercanía a donde está la persona ahora (si no se puede saber, desde el depósito). */
  const reordenarDesdeAqui = useMutation({
    mutationFn: async (paradas: ParadaDeReparto[]) => {
      const { origen, problema } = await dondeEstoy();
      await ordenarReparto(sugerir(origen ?? salida, paradas).map((p) => p.pedidoId));
      return { desdeAqui: origen !== null, problema };
    },
    onSuccess: async (r) => {
      setAviso(r.desdeAqui ? { tipo: 'exito', texto: 'Ordenamos las paradas que faltan desde donde estás ahora.' } : { tipo: 'aviso', texto: `${r.problema} Ordenamos las paradas desde el depósito.` });
      await refrescar();
    },
    onError: alFallar,
  });
  /** Antes de empezar: ordena todas las paradas por cercanía a donde está la persona ahora (si no se puede saber, desde el depósito). */
  const ordenarDesdeAquiAntes = useMutation({
    mutationFn: async () => {
      const { origen, problema } = await dondeEstoy();
      setOrdenManual(sugerir(origen ?? salida, incluidas).map((p) => p.pedidoId));
      return { desdeAqui: origen !== null, problema };
    },
    onSuccess: (r) => setAviso(r.desdeAqui ? { tipo: 'exito', texto: 'Ordenamos las paradas desde donde estás ahora.' } : { tipo: 'aviso', texto: `${r.problema} Ordenamos las paradas desde el depósito.` }),
  });
  const quitar = useMutation({
    mutationFn: (p: ParadaDeReparto) => quitarDelRecorrido(p.pedidoId),
    onSuccess: async (_r, p) => {
      setAQuitar(null);
      setAviso({ tipo: 'exito', texto: `Sacamos a ${p.comercio.nombre} del recorrido: vuelve a «por repartir» y le avisamos que no sale por ahora.` });
      await refrescar();
    },
    onError: (e) => {
      setAQuitar(null);
      alFallar(e);
    },
  });
  /** La entrega salió bien (y, si correspondía, también el cobro). */
  const alEntregar = async (r: ResultadoEntrega): Promise<void> => {
    setAEntregar(null);
    try {
      navigator.vibrate?.(60); // un toque corto: la entrega quedó registrada
    } catch {
      /* sin vibración */
    }
    if (r.errorDeCobro) setAviso({ tipo: 'aviso', texto: `Pedido #${r.numero} entregado, pero no se pudo registrar el cobro: ${r.errorDeCobro} Registralo desde Cobranzas → Registrar pago.` });
    else if (r.cobrado) setAviso({ tipo: 'exito', texto: `Pedido #${r.numero} entregado y cobrado (${formatearMoneda(r.cobrado)} en ${ETIQUETA_MEDIO[r.medio!].toLowerCase()}).` });
    else setAviso({ tipo: 'exito', texto: `Pedido #${r.numero} entregado: queda en la cuenta del comercio.` });
    await Promise.all(['reparto', 'pedidos', 'stock', 'cobranzas', 'comercios', 'comercio'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };

  /** Abre la navegación de Google Maps (en el mismo toque, para que el navegador no la bloquee). */
  const navegar = (lista: ParadaDeReparto[]): void => {
    const tramos = enlacesDeNavegacion(lista.filter(tieneLugar).map((p) => ({ punto: p.comercio.ubicacion })));
    if (!tramos[0]) return;
    // En el celular se sigue en la misma pestaña (una ventana nueva fuera de un toque la bloquea el navegador).
    if (esMovil) window.location.assign(tramos[0].url);
    else window.open(tramos[0].url, '_blank', 'noopener');
  };
  /** Primero se arma y se avisa el recorrido; unos instantes después, con el aviso a la vista, se lleva a Google Maps. */
  const navegarConDemora = (lista: ParadaDeReparto[]): void => {
    setAbriendoMapas(true);
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      setAbriendoMapas(false);
      navegar(lista);
    }, DEMORA_MAPAS_MS);
  };
  const empezar = (): void => {
    if (recorrido.length === 0) return;
    const lista = recorrido;
    iniciar.mutate(lista.map((p) => p.pedidoId), { onSuccess: () => navegarConDemora(lista) });
  };

  // Ordenar con animación y manteniendo apretada una parada para arrastrarla (antes de empezar o con el recorrido en pausa).
  const ordenando = enPausa || (editandoOrden && !enMarcha);
  const orden = useOrdenArrastrable({
    activo: ordenando,
    ids: (enMarcha ? ordenEnCamino : recorrido).map((p) => p.pedidoId),
    alOrdenar: (ids) => (enMarcha ? ordenarEnPausa(ids) : setOrdenManual(ids)),
  });
  /** Sube o baja una parada: con el recorrido en marcha (en pausa) o antes de empezar. */
  const mover = (p: ParadaDeReparto, delta: -1 | 1): void => {
    const ids = intercambiar((enMarcha ? ordenEnCamino : recorrido).map((r) => r.pedidoId), p.pedidoId, delta);
    if (!ids) return;
    orden.marcarMovida(p.pedidoId);
    if (enMarcha) ordenarEnPausa(ids);
    else setOrdenManual(ids);
  };

  // «Desmarcar todos» deja afuera los que todavía no salieron; «Marcar todos» los vuelve a incluir.
  const todosIncluidos = preparadas.every((p) => p.salioAReparto || !omitidos.has(p.pedidoId));
  const alternarTodos = (): void => setOmitidos(todosIncluidos ? new Set(preparadas.filter((p) => !p.salioAReparto).map((p) => p.pedidoId)) : new Set());

  const paradaElegida = paradas.find((p) => p.pedidoId === elegido) ?? null;
  const atrasadas = preparadas.filter((p) => p.fechaEntrega !== null && p.fechaEntrega < fecha).length;
  const todasAtrasadas = preparadas.length > 0 && atrasadas === preparadas.length;

  const fila = (p: ParadaDeReparto, numero: number | null) => {
    const estaFuera = fuera.includes(p);
    const lista = enMarcha ? ordenEnCamino : recorrido;
    return (
      <FilaDeParada
        key={p.pedidoId}
        parada={p}
        numero={numero}
        fecha={fecha}
        estaFuera={estaFuera}
        enMarcha={enMarcha}
        enPausa={enPausa}
        // Flechas para subir y bajar: antes de empezar (si se pidió cambiar el orden) o con el recorrido en pausa.
        modoOrden={(enPausa && p.salioAReparto) || (editandoOrden && !enMarcha && !estaFuera)}
        todasAtrasadas={todasAtrasadas}
        expandida={expandidas.has(p.pedidoId)}
        elegida={elegido === p.pedidoId}
        puedeSubir={lista[0] !== p && !ordenar.isPending}
        puedeBajar={lista[lista.length - 1] !== p && !ordenar.isPending}
        orden={orden}
        onAlternarExpandida={() => setExpandidas((actual) => alternarEn(actual, p.pedidoId))}
        onAlternarIncluida={() => setOmitidos((actual) => alternarEn(actual, p.pedidoId))}
        onMover={(delta) => mover(p, delta)}
        onQuitar={() => setAQuitar(p)}
        onEntregar={() => setAEntregar(p)}
      />
    );
  };

  return (
    <>
      {!enMarcha && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="fecha-reparto" className="text-[12.5px] font-semibold text-tinta-2">
              Repartir hasta el día
            </label>
            <input
              id="fecha-reparto"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="h-11 rounded-chico border border-borde bg-superficie px-3 text-[15px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15 lg:h-10 lg:text-[13.5px]"
            />
          </div>
          {fecha !== hoyArgentina() && (
            <Boton variante="secundario" onClick={() => setFecha(hoyArgentina())}>
              Hoy
            </Boton>
          )}
          <span className="pb-2.5 text-[13px] text-apagado">{describirFechaDeEntrega(fecha)}</span>
        </div>
      )}

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}
      {dia.isError && <Alerta tipo="error">No se pudo cargar el reparto. Revisá tu conexión e intentá de nuevo.</Alerta>}
      {dia.isLoading && <CargandoFilas filas={3} />}

      {dia.data && paradas.length === 0 && (
        <EstadoVacio icono="reparto" titulo="No hay pedidos para repartir" accion={<Boton variante="secundario" cargando={dia.isFetching} onClick={() => void dia.refetch()}>Actualizar</Boton>}>
          Cuando haya pedidos preparados con entrega hasta ese día, aparecen acá.
        </EstadoVacio>
      )}

      {dia.data && paradas.length > 0 && (
        <>
          {((!salida && preparadas.length > 0 && !enMarcha) || sinLugar.length > 0) && (
            <div className="flex flex-col gap-1">
              {!salida && preparadas.length > 0 && !enMarcha && <NotaChica>El administrador todavía no indicó el depósito (punto de salida): el recorrido se arma desde la primera parada.</NotaChica>}
              {sinLugar.length > 0 && (
                <NotaChica>
                  {sinLugar.length} {sinLugar.length === 1 ? 'comercio sin ubicación' : 'comercios sin ubicación'} en el mapa ({sinLugar.map((p) => p.comercio.nombre).join(', ')}): {sinLugar.length === 1 ? 'queda' : 'quedan'} al final y no {sinLugar.length === 1 ? 'entra' : 'entran'} en la navegación.
                </NotaChica>
              )}
            </div>
          )}

          <div className="flex flex-col gap-4 max-lg:pb-60 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
            <div className="contents lg:sticky lg:top-0 lg:flex lg:flex-col lg:gap-3">
              {esMovil && enMarcha && (
                <Boton variante="secundario" className="h-11" aria-expanded={verMapa} onClick={() => setVerMapa((v) => !v)}>
                  <Icono nombre="ubicacion" tamano={16} />
                  {verMapa ? 'Ocultar el mapa' : 'Ver el mapa del recorrido'}
                </Boton>
              )}
              {!(esMovil && enMarcha && !verMapa) && <MapaDelRecorrido recorrido={recorrido} fuera={fuera} entregadas={entregadas} salida={salida} elegida={paradaElegida} onElegir={setElegido} />}
              {preparadas.length > 0 && (
                <PanelDelRecorrido
                  entregadas={entregadas.length}
                  preparadas={preparadas.length}
                  enRecorrido={recorrido.length}
                  conLugar={conLugar.length}
                  kilometros={kilometros}
                  ordenArmadoAMano={ordenManual !== null}
                  enMarcha={enMarcha}
                  enPausa={enPausa}
                  abriendoMapas={abriendoMapas}
                  iniciando={iniciar.isPending}
                  pausando={pausar.isPending}
                  onEmpezar={empezar}
                  onPausar={() => pausar.mutate()}
                  onTerminar={() => setTerminando(true)}
                />
              )}
            </div>

            <div className="contents lg:flex lg:flex-col lg:gap-4">
              <EstadoDelRecorrido enMarcha={enMarcha} enPausa={enPausa} />
              <ControlesDeOrden
                enMarcha={enMarcha}
                enPausa={enPausa}
                puedeOrdenarAntes={recorrido.length > 1}
                puedeOrdenarEnPausa={ordenEnCamino.length > 1}
                editandoOrden={editandoOrden}
                hayOrdenManual={ordenManual !== null}
                ordenandoDesdeAqui={ordenarDesdeAquiAntes.isPending}
                reordenandoDesdeAqui={reordenarDesdeAqui.isPending}
                onAlternarEdicion={() => setEditandoOrden((v) => !v)}
                onDesdeDondeEstoy={() => ordenarDesdeAquiAntes.mutate()}
                onOrdenSugerido={() => setOrdenManual(null)}
                onReordenarDesdeAqui={() => reordenarDesdeAqui.mutate(ordenEnCamino)}
              />
              {todasAtrasadas && <NotaChica>{preparadas.length === 1 ? 'El pedido tiene la entrega atrasada.' : `Los ${preparadas.length} pedidos tienen la entrega atrasada.`}</NotaChica>}
              {ordenando && <ConsejoUnaVez clave="orden-de-paradas">Para cambiar el orden: tocá las flechas, o <strong>mantené apretado un pedido</strong> hasta que vibre y arrastralo adonde quieras; el que estaba ahí baja.</ConsejoUnaVez>}
              {preparadas.length > 0 && !enMarcha && (
                <div className="flex items-center justify-between gap-3">
                  <p className="m-0 text-[13px] text-apagado">Destildá los pedidos que hoy no llevás.</p>
                  <button type="button" onClick={alternarTodos} className="min-h-11 shrink-0 cursor-pointer rounded-chico border-0 bg-transparent px-2 text-[13.5px] font-semibold text-acento hover:underline lg:min-h-8">
                    {todosIncluidos ? 'Desmarcar todos' : 'Marcar todos'}
                  </button>
                </div>
              )}
              {preparadas.length > 0 && (
                <ol aria-label="Pedidos para repartir" className="m-0 flex list-none flex-col p-0">
                  {recorrido.map((p, i) => fila(p, i + 1))}
                  {fuera.map((p) => fila(p, null))}
                </ol>
              )}
              <EntregadosDelDia entregadas={entregadas} />
            </div>
          </div>
        </>
      )}

      {terminando && <ModalTerminar cantidad={enCamino.length} cargando={terminar.isPending} onCerrar={() => setTerminando(false)} onConfirmar={() => terminar.mutate()} />}
      {aQuitar && <ModalQuitar parada={aQuitar} cargando={quitar.isPending} onCerrar={() => setAQuitar(null)} onConfirmar={() => quitar.mutate(aQuitar)} />}
      {aEntregar && <ModalEntrega parada={aEntregar} onCerrar={() => setAEntregar(null)} onHecho={(r) => void alEntregar(r)} onError={(e) => { setAEntregar(null); alFallar(e); }} />}
    </>
  );
}
