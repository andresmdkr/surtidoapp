import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listarCampanas } from '../api/catalogo';
import { contadoresPedidos, listarPedidos, obtenerMiComercio } from '../api/pedidos';
import { listarAlertas } from '../api/stock';
import { useAuth } from '../auth/ContextoAuth';
import { Icono } from '../componentes/Icono';
import { PedidoSugerido } from '../componentes/catalogo/PedidoSugerido';
import { CarruselDeCampanas } from '../componentes/catalogo/CarruselDeCampanas';
import { ChipFecha, EstadoPedidoTexto } from '../componentes/PedidosUi';
import { BotonRepetirPedido } from '../carrito/RepetirPedido';
import { Encabezado } from '../layout/Encabezado';
import { ResumenPlataforma } from './plataforma/ResumenPlataforma';
import { ResumenDistribuidora } from './ResumenDistribuidora';
import { InicioPreventista } from './InicioPreventista';
import { describirDias, describirFechaDeEntrega } from '../utilidades/dias';
import { formatearFecha, formatearMoneda, primerNombre, saludoSegunHora } from '../utilidades/formato';

/** Las promociones de hoy, a la vista apenas entra el comercio: con su afiche, el descuento y hasta cuándo rigen. */
function PromocionesDestacadas() {
  const campanas = useQuery({ queryKey: ['catalogo', 'campanas'], queryFn: listarCampanas });
  const lista = campanas.data ?? [];
  if (lista.length === 0) return null;
  return (
    <section aria-label="Promociones" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="m-0 flex items-center gap-2 text-[15px] font-semibold">
          <span className="flex size-5 items-center justify-center rounded-[6px] bg-error-fondo text-error">
            <Icono nombre="oferta" tamano={12} grosor={2.4} />
          </span>
          Promociones
        </h2>
        <Link to="/ofertas" className="text-[12.5px] font-semibold">
          Ver todas →
        </Link>
      </div>
      <CarruselDeCampanas campanas={lista} />
    </section>
  );
}

/**
 * Tarjeta que acompaña al último pedido (solo en computadora, donde sobra lugar al costado): cuándo pasa el próximo reparto
 * por la zona del comercio y cuánto crédito le queda. Son los mismos datos que se ven al revisar un pedido.
 */
function ProximaEntrega() {
  const miComercio = useQuery({ queryKey: ['mi-comercio'], queryFn: obtenerMiComercio });
  if (!miComercio.data) return null;
  const { zona, cuenta } = miComercio.data;
  const credito = cuenta.limiteCredito === null ? 'Sin tope' : Number(cuenta.limiteCredito) === 0 ? 'Solo contado' : formatearMoneda(cuenta.creditoDisponible ?? 0);
  return (
    <div className="hidden w-full max-w-[320px] flex-col gap-3 rounded-[14px] bg-superficie/75 px-5 py-[18px] lg:flex">
      <span className="flex items-center gap-2 text-[13px] font-semibold">
        <span className="flex size-5 items-center justify-center rounded-[6px] bg-acento-fondo text-acento">
          <Icono nombre="reparto" tamano={12} grosor={2.4} />
        </span>
        Tu próxima entrega
      </span>
      <div className="flex flex-col gap-0.5">
        <span className="text-[17px] font-semibold tracking-[-0.01em] first-letter:uppercase">{zona?.proximaEntrega ? describirFechaDeEntrega(zona.proximaEntrega) : 'A coordinar con la distribuidora'}</span>
        {zona && (
          <span className="text-[12px] text-tinta-3">
            Zona {zona.nombre} · reparto {describirDias(zona.diasEntrega)}
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-between border-t border-borde pt-3 text-[13px]">
        <span className="text-tinta-3">Crédito disponible</span>
        <span className="font-semibold">{credito}</span>
      </div>
    </div>
  );
}

/** Inicio del comercio: sus últimos pedidos y el acceso rápido para pedir de nuevo. */
function InicioComercio() {
  const recientes = useQuery({ queryKey: ['pedidos', { limite: 3, inicio: true }], queryFn: () => listarPedidos({ limite: 3 }) });
  const ultimo = recientes.data?.datos[0];

  return (
    <>
      <section className="bloque-destacado flex min-h-[214px] items-center justify-between gap-5 rounded-grande p-4 sm:p-[18px]">
        <div className="flex w-full max-w-[460px] flex-col gap-3 rounded-[14px] bg-superficie px-5 py-[18px] shadow-destacada">
          <span className="flex items-center gap-2 text-[13px] font-semibold">
            <span className="flex size-5 items-center justify-center rounded-[6px] bg-acento-fondo text-acento">
              <Icono nombre="pedidos" tamano={12} grosor={2.4} />
            </span>
            {ultimo ? 'Tu último pedido' : 'Tu primer pedido'}
          </span>
          {ultimo ? (
            <>
              <div className="flex items-center gap-3">
                <ChipFecha fecha={ultimo.estado === 'cancelado' ? null : ultimo.fechaEntrega} />
                <div className="flex flex-col gap-0.5">
                  <Link to={`/pedidos/${ultimo.id}`} className="text-[14px] font-semibold text-tinta no-underline hover:text-acento">
                    Pedido #{ultimo.numero} · {formatearMoneda(ultimo.total)}
                  </Link>
                  <span className="flex items-center gap-2 text-[12px] text-apagado">
                    <EstadoPedidoTexto estado={ultimo.estado} />· {formatearFecha(ultimo.creadoEn)}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <BotonRepetirPedido />
                <Link to="/catalogo" className="inline-flex h-11 items-center justify-center rounded-chico border border-borde-2 bg-superficie px-4 text-[13px] font-semibold text-tinta no-underline shadow-suave hover:bg-suave-2 hover:text-tinta">
                  Armar un pedido nuevo
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="m-0 text-[13.5px] leading-relaxed text-tinta-3">Todavía no hiciste ningún pedido. Elegí productos del catálogo y te los llevamos en el próximo reparto.</p>
              <Link to="/catalogo" className="inline-flex h-10 w-fit items-center rounded-chico bg-oscuro px-4 text-[13px] font-semibold text-white no-underline hover:bg-oscuro-hover hover:text-white">
                Ir al catálogo
              </Link>
            </>
          )}
        </div>
        <ProximaEntrega />
      </section>

      <PedidoSugerido limite={3} enlaceAlCatalogo />

      <PromocionesDestacadas />

      {recientes.data && recientes.data.datos.length > 1 && (
        <section aria-label="Pedidos recientes" className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[15px] font-semibold">Pedidos recientes</h2>
            <Link to="/pedidos" className="text-[12.5px] font-semibold">
              Ver todos →
            </Link>
          </div>
          <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
            {recientes.data.datos.map((p) => (
              <li key={p.id} className="flex items-center gap-3.5 py-2.5">
                <ChipFecha fecha={p.estado === 'cancelado' ? null : p.fechaEntrega} />
                <Link to={`/pedidos/${p.id}`} className="min-w-0 flex-1 text-[13.5px] font-semibold text-tinta no-underline hover:text-acento">
                  Pedido #{p.numero}
                </Link>
                <span className="hidden sm:block"><EstadoPedidoTexto estado={p.estado} /></span>
                <span className="text-[13.5px] font-semibold">{formatearMoneda(p.total)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Inicio del repartidor: cuántos pedidos tiene para llevar y el acceso directo a su hoja de entregas. */
function InicioRepartidor() {
  const contadores = useQuery({ queryKey: ['pedidos', 'contadores'], queryFn: contadoresPedidos, refetchInterval: 60_000 });
  const paraRepartir = contadores.data?.preparado;
  return (
    <section className="bloque-destacado flex min-h-[214px] items-center rounded-grande p-4 sm:p-[18px]">
      <div className="flex w-full max-w-[460px] flex-col gap-3 rounded-[14px] bg-superficie px-5 py-[18px] shadow-destacada">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <span className="flex size-5 items-center justify-center rounded-[6px] bg-acento-fondo text-acento">
            <Icono nombre="reparto" tamano={12} grosor={2.4} />
          </span>
          Tu jornada
        </span>
        <p className="m-0 text-[13.5px] leading-relaxed text-tinta-3">
          {paraRepartir === undefined ? 'Buscando tus entregas…' : paraRepartir === 0 ? 'No tenés pedidos para repartir por ahora. Cuando haya uno preparado, te llega un aviso.' : `Tenés ${paraRepartir} ${paraRepartir === 1 ? 'pedido listo' : 'pedidos listos'} para repartir.`}
        </p>
        <Link to="/pedidos" className="inline-flex h-11 w-fit items-center rounded-chico bg-oscuro px-4 text-[14px] font-semibold text-white no-underline hover:bg-oscuro-hover hover:text-white lg:h-10 lg:text-[13px]">
          Ver mis entregas
        </Link>
      </div>
    </section>
  );
}

/** Un acceso del inicio del depósito: cuántas cosas esperan y a dónde ir a resolverlas. */
function Pendiente({ a, cantidad, titulo, detalle, tono }: { a: string; cantidad: number | undefined; titulo: string; detalle: string; tono: 'aviso' | 'error' | 'acento' }) {
  const color = cantidad ? { aviso: 'text-aviso', error: 'text-error', acento: 'text-acento' }[tono] : 'text-apagado';
  return (
    <Link to={a} className="flex items-center gap-4 rounded-tarjeta border border-linea bg-superficie px-4 py-3.5 text-inherit no-underline hover:border-borde-2 hover:bg-suave-2/60">
      <span className={`w-12 shrink-0 text-center text-[26px] font-bold tracking-tight ${color}`}>{cantidad ?? '…'}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px] font-semibold">{titulo}</span>
        <span className="text-[12.5px] text-tinta-3">{detalle}</span>
      </span>
      <span aria-hidden="true" className="text-apagado"><Icono nombre="flecha" tamano={16} /></span>
    </Link>
  );
}

/** Inicio del depósito: lo que espera que lo confirme, lo que hay que preparar y lo que falta en stock, con un acceso a cada lista. */
function InicioDeposito() {
  const contadores = useQuery({ queryKey: ['pedidos', 'contadores'], queryFn: contadoresPedidos, refetchInterval: 60_000 });
  const alertas = useQuery({ queryKey: ['stock', 'alertas'], queryFn: listarAlertas, staleTime: 60_000 });
  const c = contadores.data;
  return (
    <section aria-label="Tu jornada" className="flex flex-col gap-2.5 sm:max-w-[560px]">
      <Pendiente a="/pedidos?estado=pendiente" cantidad={c ? c.pendiente + c.revisar : undefined} titulo="Por confirmar o revisar" detalle="Pedidos nuevos: revisá que haya stock y confirmalos." tono="aviso" />
      <Pendiente a="/pedidos?estado=confirmado" cantidad={c?.confirmado} titulo="Para preparar" detalle="Pedidos confirmados: armalos y marcalos como preparados." tono="acento" />
      <Pendiente a="/stock" cantidad={alertas.data?.total} titulo="Productos bajo el mínimo" detalle="Lo que conviene reponer antes de que falte." tono="error" />
    </section>
  );
}

/**
 * Pantalla de inicio. Para el personal de la distribuidora, el resumen con ventas, cobranzas y pedidos
 * llega en una etapa posterior; por ahora muestra el saludo y el bloque destacado del diseño.
 */
export function Inicio() {
  const { perfil, tiene } = useAuth();
  if (!perfil) return null;
  const esComercio = perfil.rol === 'comercio';
  const veResumen = tiene('reportes:ver');
  const esDueno = tiene('plataforma:gestionar');

  return (
    <>
      <Encabezado
        titulo={`${saludoSegunHora()}, ${primerNombre(perfil.nombre)}`}
        subtitulo={esDueno ? 'Las distribuidoras que usan SurtidoAPP y lo que se cobra por el servicio.' : esComercio ? 'Armá tu pedido cuando quieras: te lo entregamos en el próximo día de reparto.' : perfil.rol === 'preventista' ? 'Cómo te va en el mes y a quién conviene visitar.' : perfil.rol === 'repartidor' ? 'Lo que tenés para entregar.' : perfil.rol === 'deposito' ? 'Lo que espera en el depósito. Tocá cada uno para ir a la lista.' : veResumen ? 'Así viene el negocio este mes.' : 'Elegí una sección del menú para empezar.'}
      />
      {esDueno ? (
        <ResumenPlataforma />
      ) : esComercio ? (
        <InicioComercio />
      ) : perfil.rol === 'repartidor' ? (
        <InicioRepartidor />
      ) : perfil.rol === 'preventista' ? (
        <InicioPreventista />
      ) : perfil.rol === 'deposito' ? (
        <InicioDeposito />
      ) : veResumen ? (
        <ResumenDistribuidora />
      ) : (
        <section className="bloque-destacado flex min-h-[214px] items-center rounded-grande p-4 sm:p-[18px]">
          <div className="flex max-w-[420px] flex-col gap-2.5 rounded-[14px] bg-superficie px-5 py-[18px] shadow-destacada">
            <span className="flex items-center gap-2 text-[13px] font-semibold">
              <span className="flex size-5 items-center justify-center rounded-[6px] bg-acento-fondo text-acento">
                <Icono nombre="reportes" tamano={12} grosor={2.4} />
              </span>
              Tu jornada
            </span>
            <p className="m-0 text-[13.5px] leading-relaxed text-tinta-3">Entrá a Pedidos para ver lo que hay para entregar y registrá los cobros desde Cobranzas.</p>
          </div>
        </section>
      )}
    </>
  );
}
