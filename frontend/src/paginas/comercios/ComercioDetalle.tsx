import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { editarComercio, ETIQUETA_CONDICION_IVA, listarPreventistas, obtenerComercio, type ComercioDetalle as Detalle } from '../../api/comercios';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { BarraCredito, describirLimite } from '../../componentes/BarraCredito';
import { Boton } from '../../componentes/Boton';
import { ContrasenaTemporal } from '../../componentes/ContrasenaTemporal';
import { EnlaceEmail, EnlaceMapa, EnlaceTelefono, IconoWhatsapp } from '../../componentes/Contacto';
import { Icono } from '../../componentes/Icono';
import { DiasDeEntrega } from '../../componentes/DiasSelector';
import { Insignia } from '../../componentes/Insignia';
import { Modal } from '../../componentes/Modal';
import { VolverA } from '../../componentes/VolverA';
import { Encabezado } from '../../layout/Encabezado';
import { urlMapa, urlTelefono, urlWhatsapp } from '../../utilidades/contacto';
import { describirDias, describirFechaDeEntrega } from '../../utilidades/dias';
import { formatearFecha, formatearFechaHora, formatearMoneda } from '../../utilidades/formato';
import { AccionesDeUsuario } from '../usuarios/AccionesDeUsuario';
import { UsuarioFormulario } from '../usuarios/UsuarioFormulario';
import { ComercioFormulario } from './ComercioFormulario';
import { UbicacionDelComercio } from './UbicacionDelComercio';

function Tarjeta({ titulo, children, accion }: { titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[15px] font-semibold">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Solo en el celular: lo más usado de un comercio a la vista (cuánto debe y cuánto puede pedir) y tres toques para contactarlo. */
function ResumenRapido({ comercio: c, ultimoPedido, ultimoPedidoId }: { comercio: Detalle; ultimoPedido: string | null; ultimoPedidoId: number | null }) {
  const { tiene } = useAuth();
  // Cada dato lleva a su detalle si la persona puede verlo: la deuda y el crédito, a la cuenta del comercio; el último pedido, a ese pedido.
  const aCuenta = tiene('cuenta:ver_todas') ? `/cobranzas/${c.id}` : null;
  const aPedido = (tiene('pedidos:ver_todos') || tiene('pedidos:ver_cartera')) && ultimoPedidoId !== null ? `/pedidos/${ultimoPedidoId}` : null;
  const whatsapp = c.telefono ? urlWhatsapp(c.telefono) : null;
  const acciones = [
    whatsapp && { href: whatsapp, etiqueta: 'WhatsApp', aria: `WhatsApp con ${c.nombre}`, icono: <IconoWhatsapp tamano={18} />, externo: true },
    c.telefono && { href: urlTelefono(c.telefono), etiqueta: 'Llamar', aria: `Llamar a ${c.nombre}`, icono: <Icono nombre="telefono" tamano={17} grosor={2} />, externo: false },
    c.direccion && { href: urlMapa(c.direccion), etiqueta: 'Cómo llegar', aria: `Cómo llegar a ${c.nombre}`, icono: <Icono nombre="ubicacion" tamano={17} grosor={2} />, externo: true },
  ].filter(Boolean) as { href: string; etiqueta: string; aria: string; icono: ReactNode; externo: boolean }[];
  const saldo = c.cuenta ? Number(c.cuenta.saldo) : null;
  return (
    <div className="flex flex-col gap-3 lg:hidden">
      {c.cuenta && (
        <dl className="m-0 grid grid-cols-3 gap-2 text-center">
          {[
            ['Debe', aCuenta, `Ver la cuenta corriente de ${c.nombre}`, saldo !== null && saldo > 0 ? formatearMoneda(c.cuenta.saldo) : 'Al día', saldo !== null && saldo > 0 ? (Number(c.cuenta.vencido) > 0 ? 'text-error' : 'text-aviso') : 'text-exito'],
            ['Puede pedir', aCuenta, `Ver la cuenta corriente de ${c.nombre}`, c.cuenta.creditoDisponible === null ? 'Sin tope' : formatearMoneda(c.cuenta.creditoDisponible), c.cuenta.excedido ? 'text-error' : 'text-tinta'],
            ['Último pedido', aPedido, 'Ver el último pedido', ultimoPedido ? formatearFecha(ultimoPedido) : '—', 'text-tinta'],
          ].map(([t, destino, ariaDestino, v, color]) => {
            const contenido = (
              <>
                <dt className="text-[11.5px] text-apagado">{t}</dt>
                <dd className={`m-0 text-[15px] font-bold ${color}`}>{v}</dd>
              </>
            );
            const clases = 'flex flex-col gap-0.5 rounded-chico bg-suave-2 px-2 py-2.5';
            return destino ? (
              <Link key={t} to={destino} aria-label={`${ariaDestino}: ${t} ${v}`} className={`${clases} text-inherit no-underline transition active:scale-[0.97] active:bg-suave`}>
                {contenido}
              </Link>
            ) : (
              <div key={t} className={clases}>
                {contenido}
              </div>
            );
          })}
        </dl>
      )}
      {acciones.length > 0 && (
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${acciones.length}, minmax(0, 1fr))` }}>
          {acciones.map((a) => (
            <a key={a.etiqueta} href={a.href} aria-label={a.aria} {...(a.externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="flex h-12 items-center justify-center gap-2 rounded-chico border border-borde-2 bg-superficie text-[14px] font-semibold text-tinta no-underline shadow-suave transition duration-150 active:scale-[0.97] active:bg-suave-2">
              {a.icono}
              {a.etiqueta}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** Elige el preventista del comercio ahí mismo (no depende de la zona). Al cambiarlo, se guarda y se le avisa al preventista. */
function PreventistaDelComercio({ comercio }: { comercio: Detalle }) {
  const cliente = useQueryClient();
  const preventistas = useQuery({ queryKey: ['preventistas'], queryFn: listarPreventistas });
  const [error, setError] = useState<string | null>(null);
  const guardar = useMutation({
    mutationFn: (id: number | null) => editarComercio(comercio.id, { preventistaId: id }),
    onSuccess: async () => {
      setError(null);
      await Promise.all(['comercio', 'comercios', 'preventistas'].map((k) => cliente.invalidateQueries({ queryKey: [k] })));
    },
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo cambiar el preventista.'),
  });
  return (
    <span className="flex flex-col items-end gap-1">
      <select
        aria-label={`Preventista de ${comercio.nombre}`}
        value={comercio.preventista?.id ?? ''}
        disabled={guardar.isPending}
        onChange={(e) => guardar.mutate(e.target.value === '' ? null : Number(e.target.value))}
        className="h-8 max-w-[220px] rounded-chico border border-borde bg-superficie px-2 text-[13px] font-semibold focus:border-acento focus:outline-none"
      >
        <option value="">Sin preventista</option>
        {preventistas.data?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nombre}
          </option>
        ))}
      </select>
      {error && <span className="text-[12px] font-normal text-error">{error}</span>}
    </span>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-linea-2 py-2 text-[13px] last:border-b-0">
      <dt className="shrink-0 text-apagado">{etiqueta}</dt>
      <dd className="seleccionable m-0 text-right font-semibold break-words">{children || <span className="font-normal text-apagado">—</span>}</dd>
    </div>
  );
}

export function ComercioDetalle() {
  const { id: idTexto } = useParams();
  const id = Number(idTexto);
  const { tiene, perfil } = useAuth();
  const ubicacion = useLocation();
  const cliente = useQueryClient();
  const comercio = useQuery({ queryKey: ['comercio', id], queryFn: () => obtenerComercio(id), enabled: Number.isInteger(id) });
  const [editando, setEditando] = useState(false);
  const [agregandoUsuario, setAgregandoUsuario] = useState(false);
  const [confirmandoBaja, setConfirmandoBaja] = useState(false);
  const [temporal, setTemporal] = useState<{ nombre: string; email: string; password: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>((ubicacion.state as { aviso?: string } | null)?.aviso ?? null);
  const [error, setError] = useState<string | null>(null);

  const cambiarEstado = useMutation({
    mutationFn: (activo: boolean) => editarComercio(id, { activo }),
    onSuccess: async (actualizado) => {
      setConfirmandoBaja(false);
      setError(null);
      setAviso(actualizado.activo ? 'El comercio volvió a estar activo. Sus usuarios siguen desactivados: activalos de a uno si corresponde.' : 'Dimos de baja al comercio y desactivamos a sus usuarios.');
      await Promise.all(['comercio', 'comercios', 'zonas', 'usuarios'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
    },
    onError: (e) => {
      setConfirmandoBaja(false);
      setError(e instanceof ErrorApi ? e.message : 'No se pudo cambiar el estado del comercio. Intentá de nuevo.');
    },
  });

  if (comercio.isLoading) return <p role="status" className="text-[13px] text-apagado">Cargando comercio…</p>;
  if (comercio.isError || !comercio.data) {
    const noExiste = comercio.error instanceof ErrorApi && comercio.error.estado === 404;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
        <h1 className="m-0 font-serif text-[26px] font-medium">{noExiste ? 'No encontramos ese comercio' : 'No se pudo cargar el comercio'}</h1>
        <Link to="/comercios" className="text-[13px] font-semibold">
          Volver a comercios
        </Link>
      </div>
    );
  }

  const c: Detalle = comercio.data;
  const puedeGestionar = tiene('comercios:gestionar');
  // El personal que carga pedidos (preventista, vendedor, administrador) puede tomar uno a nombre de este comercio.
  const puedeTomarPedido = tiene('pedidos:crear') && c.activo;
  const { estadisticas: est } = c;

  return (
    <>
      <VolverA a="/comercios" texto={perfil?.rol === 'preventista' ? 'Mi cartera' : 'Comercios'} />
      <Encabezado
        titulo={c.nombre}
        subtitulo={
          <span className="flex flex-wrap items-center gap-2">
            {c.activo ? <Insignia tono="exito">Activo</Insignia> : <Insignia>Inactivo</Insignia>}
            <Insignia tono={c.condicionIva === 'responsable_inscripto' ? 'acento' : 'neutro'}>{ETIQUETA_CONDICION_IVA[c.condicionIva]}</Insignia>
            {c.cuenta && Number(c.cuenta.vencido) > 0 && <Insignia tono="error">Deuda vencida {formatearMoneda(c.cuenta.vencido)}</Insignia>}
            {c.cuenta?.excedido && <Insignia tono="aviso">Superó su límite de crédito</Insignia>}
          </span>
        }
      />

      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}

      <ResumenRapido comercio={c} ultimoPedido={est.ultimoPedido} ultimoPedidoId={est.ultimoPedidoId} />

      {(puedeGestionar || puedeTomarPedido) && (
        <div className="flex flex-wrap gap-2.5">
          {puedeTomarPedido && (
            <Link to={`/pedidos/tomar/${c.id}`} className="inline-flex h-10 items-center gap-2 rounded-chico bg-oscuro px-4 text-[13.5px] font-semibold text-white no-underline hover:bg-oscuro-hover hover:text-white">
              <Icono nombre="pedidos" tamano={16} grosor={2.2} />
              Tomar pedido
            </Link>
          )}
          {puedeGestionar && (
            <>
          <Boton variante="secundario" onClick={() => { setAviso(null); setEditando(true); }}>
            Editar datos
          </Boton>
          {c.activo ? (
            <Boton variante="fantasma" className="text-error hover:bg-error-fondo" onClick={() => { setAviso(null); setConfirmandoBaja(true); }}>
              Dar de baja
            </Boton>
          ) : (
            <Boton variante="secundario" cargando={cambiarEstado.isPending} onClick={() => cambiarEstado.mutate(true)}>
              Reactivar comercio
            </Boton>
          )}
            </>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Tarjeta titulo="Datos del comercio">
          <dl className="m-0">
            <Dato etiqueta="Razón social">{c.razonSocial}</Dato>
            <Dato etiqueta="CUIT">{c.cuit}</Dato>
            <Dato etiqueta="Dirección">{c.direccion && <EnlaceMapa discreto direccion={c.direccion} />}</Dato>
            <Dato etiqueta="Contacto">{c.contacto}</Dato>
            <Dato etiqueta="Teléfono">{c.telefono && <EnlaceTelefono discreto telefono={c.telefono} className="justify-end" />}</Dato>
            <Dato etiqueta="Email">{c.email && <EnlaceEmail discreto email={c.email} />}</Dato>
            <Dato etiqueta="Preventista">{puedeGestionar ? <PreventistaDelComercio comercio={c} /> : c.preventista?.nombre}</Dato>
            <Dato etiqueta="Cliente desde">{formatearFecha(c.creadoEn)}</Dato>
          </dl>
        </Tarjeta>

        <div className="flex flex-col gap-5">
          <div className="order-3 lg:order-1">
            <UbicacionDelComercio comercio={c} puedeEditar={tiene('comercios:gestionar')} />
          </div>
          <div className="order-2">
          <Tarjeta titulo="Reparto">
            {c.zonaDetalle ? (
              <dl className="m-0">
                <Dato etiqueta="Zona">{c.zonaDetalle.nombre}</Dato>
                <Dato etiqueta="Días de entrega">
                  <span className="flex flex-col items-end gap-1.5">
                    <DiasDeEntrega dias={c.zonaDetalle.diasEntrega} />
                    <span className="text-[12px] font-normal text-apagado">{describirDias(c.zonaDetalle.diasEntrega)}</span>
                  </span>
                </Dato>
                <Dato etiqueta="Próxima entrega">{describirFechaDeEntrega(c.zonaDetalle.proximaEntrega)}</Dato>
              </dl>
            ) : (
              <p className="m-0 text-[13px] text-tinta-3">Todavía no tiene zona de reparto. Asignale una desde “Editar datos” para calcular su fecha de entrega.</p>
            )}
          </Tarjeta>
          </div>

          {c.cuenta && (
            <div className="order-1 lg:order-3">
            <Tarjeta titulo="Cuenta corriente" accion={tiene('cuenta:ver_todas') ? <Link to={`/cobranzas/${c.id}`} className="text-[12.5px] font-semibold">Ver cuenta →</Link> : undefined}>
              <BarraCredito cuenta={c.cuenta} />
              <dl className="m-0">
                <Dato etiqueta="Saldo (lo que debe)">{formatearMoneda(c.cuenta.saldo)}</Dato>
                <Dato etiqueta="Deuda vencida">{Number(c.cuenta.vencido) > 0 ? <span className="text-error">{formatearMoneda(c.cuenta.vencido)}</span> : '—'}</Dato>
                <Dato etiqueta="Límite de crédito">{describirLimite(c.cuenta.limiteCredito)}</Dato>
                {c.cuenta.creditoDisponible !== null && (
                  <Dato etiqueta="Crédito disponible">
                    <span className={c.cuenta.excedido ? 'text-error' : ''}>{formatearMoneda(c.cuenta.creditoDisponible)}</span>
                  </Dato>
                )}
              </dl>
            </Tarjeta>
            </div>
          )}
        </div>
      </div>

      <Tarjeta titulo="Actividad">
        <dl className="m-0 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
          <Dato etiqueta="Pedidos entregados">{est.pedidosEntregados}</Dato>
          <Dato etiqueta="Total comprado">{formatearMoneda(est.totalComprado)}</Dato>
          <Dato etiqueta="Pedidos en curso">{est.pedidosAbiertos}</Dato>
          <Dato etiqueta="Último pedido">{est.ultimoPedido ? (tiene('pedidos:ver_todos') || tiene('pedidos:ver_cartera')) && est.ultimoPedidoId !== null ? <Link to={`/pedidos/${est.ultimoPedidoId}`}>{formatearFecha(est.ultimoPedido)}</Link> : formatearFecha(est.ultimoPedido) : null}</Dato>
        </dl>
      </Tarjeta>

      {c.usuarios && (
        <Tarjeta
          titulo="Usuarios con acceso"
          accion={
            c.activo && (
              <Boton variante="secundario" className="h-8 px-3" onClick={() => setAgregandoUsuario(true)}>
                Agregar usuario
              </Boton>
            )
          }
        >
          {c.usuarios.length === 0 ? (
            <p className="m-0 text-[13px] text-tinta-3">Este comercio todavía no tiene usuarios: nadie puede hacer pedidos desde el sistema. Agregá el primero con “Agregar usuario”.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
              {c.usuarios.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                      {u.nombre}
                      {!u.activo && <Insignia>Inactivo</Insignia>}
                      {u.debeCambiarPassword && <Insignia tono="aviso">Contraseña temporal</Insignia>}
                    </span>
                    <span className="text-[12px] text-apagado">
                      {u.email} · {u.ultimoAccesoEn ? `último ingreso ${formatearFechaHora(u.ultimoAccesoEn)}` : 'nunca ingresó'}
                    </span>
                  </div>
                  <AccionesDeUsuario usuario={u} onError={setError} />
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      )}

      {editando && (
        <ComercioFormulario
          comercio={c}
          onCerrar={() => setEditando(false)}
          onGuardado={() => {
            setEditando(false);
            setAviso('Guardamos los cambios.');
          }}
        />
      )}
      {agregandoUsuario && (
        <UsuarioFormulario
          comercioFijo={{ id: c.id, nombre: c.nombre }}
          onCerrar={() => setAgregandoUsuario(false)}
          onCreado={(usuario, password) => {
            setAgregandoUsuario(false);
            if (password) setTemporal({ nombre: usuario.nombre, email: usuario.email, password });
          }}
        />
      )}
      {temporal && <ContrasenaTemporal {...temporal} onCerrar={() => setTemporal(null)} />}
      {confirmandoBaja && (
        <Modal titulo="¿Dar de baja el comercio?" etiqueta={c.nombre} onCerrar={() => setConfirmandoBaja(false)} ancho={460}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            El comercio deja de aparecer en las listas y <strong>sus usuarios no van a poder ingresar</strong>. El historial de pedidos y pagos se conserva. Podés reactivarlo cuando quieras.
          </p>
          {c.cuenta && Number(c.cuenta.saldo) > 0 && <Alerta tipo="aviso">Este comercio todavía debe {formatearMoneda(c.cuenta.saldo)}. Dar de baja no borra la deuda.</Alerta>}
          <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
            <Boton variante="secundario" onClick={() => setConfirmandoBaja(false)}>
              Cancelar
            </Boton>
            <Boton className="bg-error hover:bg-[#c93a3f]" cargando={cambiarEstado.isPending} onClick={() => cambiarEstado.mutate(false)}>
              Sí, dar de baja
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
