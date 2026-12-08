import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import {
  cambiarEstadoDistribuidora,
  editarSuscripcion,
  emitirCobro,
  listarPlanes,
  obtenerDistribuidora,
  restablecerAdminDeDistribuidora,
  type CobroServicio,
  type DetalleDistribuidora,
  type EstadoServicio,
} from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { ContrasenaTemporal } from '../../componentes/ContrasenaTemporal';
import { Modal } from '../../componentes/Modal';
import { EnlaceEmail, EnlaceMapa } from '../../componentes/Contacto';
import { Selector } from '../../componentes/Selector';
import { VolverA } from '../../componentes/VolverA';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFecha, formatearFechaHora, formatearMoneda, parsearImporte } from '../../utilidades/formato';
import { AccionesDeCobro, colorCumplimiento, Dato, DescripcionCobro, describirCumplimiento, ImporteCobro, InsigniaCobro, InsigniaServicio, ModalAnularCobro, ModalPagarCobro, Tarjeta } from './comun';

const mensajeDe = (error: unknown, porDefecto: string): string => (error instanceof ErrorApi ? error.message : porDefecto);
const CONDICIONES: Record<string, string> = { responsable_inscripto: 'Responsable inscripto', monotributo: 'Monotributo', exento: 'Exento' };
const CLAVES = ['plataforma-distribuidoras', 'plataforma-distribuidora', 'plataforma-resumen', 'plataforma-cobros'];

/** Suspende, da de baja o reactiva el servicio. Al suspender o dar de baja se pide el motivo, que ve la distribuidora. */
function ModalEstado({ distribuidora, destino, onCerrar }: { distribuidora: DetalleDistribuidora; destino: EstadoServicio; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const [motivo, setMotivo] = useState(destino === 'suspendida' && Number(distribuidora.cumplimiento.importeVencido) > 0 ? 'Falta de pago de la cuota del servicio' : '');
  const [error, setError] = useState<string | undefined>();
  const cambiar = useMutation({
    mutationFn: () => cambiarEstadoDistribuidora(distribuidora.id, destino, motivo.trim() || undefined),
    onSuccess: async () => {
      await Promise.all(CLAVES.map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCerrar();
    },
  });
  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    if (destino !== 'activa' && motivo.trim().length < 3) return setError('Indicá el motivo: se le muestra a la distribuidora');
    cambiar.mutate();
  };
  const titulo = destino === 'activa' ? 'Reactivar servicio' : destino === 'suspendida' ? 'Suspender servicio' : 'Dar de baja';
  return (
    <Modal titulo={titulo} etiqueta={distribuidora.nombre} onCerrar={onCerrar} ancho={500}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {destino === 'activa' ? (
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">La distribuidora y todos sus usuarios vuelven a poder ingresar con las mismas credenciales de siempre. Sus datos están intactos.</p>
        ) : (
          <Alerta tipo="aviso">
            {destino === 'suspendida'
              ? 'Todos los usuarios de la distribuidora (administradores, vendedores, repartidores y comercios) pierden el acceso ahora mismo y las sesiones abiertas se cierran. Podés reactivarla cuando regularice.'
              : 'Se corta el acceso de todos sus usuarios ahora mismo y deja de generarse la cuota mensual. Los datos se conservan; si el cliente vuelve, se puede reactivar.'}
          </Alerta>
        )}
        {cambiar.isError && <Alerta tipo="error">{mensajeDe(cambiar.error, 'No se pudo cambiar el estado.')}</Alerta>}
        {destino !== 'activa' && <Campo etiqueta="Motivo" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(undefined); }} error={error} maxLength={300} ayuda="Lo ve quien intente ingresar" autoComplete="off" />}
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={cambiar.isPending}>
            {titulo}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

function ModalSuscripcion({ distribuidora, onCerrar }: { distribuidora: DetalleDistribuidora; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const planes = useQuery({ queryKey: ['plataforma-planes'], queryFn: listarPlanes });
  const [planId, setPlanId] = useState(distribuidora.plan ? String(distribuidora.plan.id) : '');
  const [precio, setPrecio] = useState(distribuidora.precioMensual ? String(Number(distribuidora.precioMensual)) : '');
  const [dia, setDia] = useState(String(distribuidora.diaVencimiento));
  const [error, setError] = useState<string | undefined>();
  const guardar = useMutation({
    mutationFn: (precioMensual: string | null) => editarSuscripcion(distribuidora.id, { planId: planId ? Number(planId) : null, precioMensual, diaVencimiento: Number(dia) }),
    onSuccess: async () => {
      await Promise.all(CLAVES.map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCerrar();
    },
  });
  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    if (!precio.trim()) return guardar.mutate(null);
    const importe = parsearImporte(precio);
    if (!importe) return setError('El importe no es válido');
    guardar.mutate(importe);
  };
  return (
    <Modal titulo="Suscripción" etiqueta={distribuidora.nombre} onCerrar={onCerrar} ancho={500}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13px] text-tinta-3">Los cambios valen desde la próxima cuota: las ya emitidas conservan su importe.</p>
        {guardar.isError && <Alerta tipo="error">{mensajeDe(guardar.error, 'No se pudo guardar.')}</Alerta>}
        <Selector etiqueta="Plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">Sin plan</option>
          {planes.data?.filter((p) => p.activo || String(p.id) === planId).map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre} · {formatearMoneda(p.precioMensual)}
            </option>
          ))}
        </Selector>
        <Campo etiqueta="Precio mensual" inputMode="decimal" value={precio} onChange={(e) => { setPrecio(e.target.value); setError(undefined); }} error={error} ayuda="Vacío = no se le cobra" autoComplete="off" />
        <Selector etiqueta="Vence el día" value={dia} onChange={(e) => setDia(e.target.value)} ayuda="De cada mes">
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Selector>
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardar.isPending}>
            Guardar
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

function ModalEmitirCuota({ distribuidora, onCerrar }: { distribuidora: DetalleDistribuidora; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const hoy = new Date();
  const [periodo, setPeriodo] = useState(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`);
  const emitir = useMutation({
    mutationFn: () => emitirCobro(distribuidora.id, periodo),
    onSuccess: async () => {
      await Promise.all(CLAVES.map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCerrar();
    },
  });
  return (
    <Modal titulo="Emitir una cuota" etiqueta={distribuidora.nombre} onCerrar={onCerrar} ancho={440}>
      <form onSubmit={(e) => { e.preventDefault(); emitir.mutate(); }} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13px] text-tinta-3">Las cuotas se emiten solas cada mes. Usá esto para un mes anterior o para volver a emitir una cuota anulada.</p>
        {emitir.isError && <Alerta tipo="error">{mensajeDe(emitir.error, 'No se pudo emitir la cuota.')}</Alerta>}
        <Campo etiqueta="Mes" type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)} required />
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={emitir.isPending} disabled={!/^\d{4}-\d{2}$/.test(periodo)}>
            Emitir cuota
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

/** Ficha de una distribuidora cliente: estado del servicio, suscripción, cumplimiento de pagos y cuotas. */
export function DistribuidoraDetalle() {
  const { id: idTexto } = useParams();
  const id = Number(idTexto);
  const cliente = useQueryClient();
  const consulta = useQuery({ queryKey: ['plataforma-distribuidora', id], queryFn: () => obtenerDistribuidora(id), enabled: Number.isInteger(id) });
  const [cambiando, setCambiando] = useState<EstadoServicio | null>(null);
  const [editandoSuscripcion, setEditandoSuscripcion] = useState(false);
  const [emitiendo, setEmitiendo] = useState(false);
  const [pagando, setPagando] = useState<CobroServicio | null>(null);
  const [anulando, setAnulando] = useState<CobroServicio | null>(null);
  const [temporal, setTemporal] = useState<{ nombre: string; email: string; password: string } | null>(null);
  const [confirmandoRestablecer, setConfirmandoRestablecer] = useState(false);

  const restablecer = useMutation({
    mutationFn: () => restablecerAdminDeDistribuidora(id),
    onSuccess: async (res) => {
      setConfirmandoRestablecer(false);
      setTemporal({ nombre: consulta.data?.adminEmail ?? 'el administrador', email: res.email, password: res.passwordTemporal });
      await cliente.invalidateQueries({ queryKey: ['plataforma-distribuidora', id] });
    },
  });

  if (consulta.isError) {
    return (
      <>
        <Encabezado titulo="Distribuidora" />
        <Alerta tipo="error">{consulta.error instanceof ErrorApi && consulta.error.estado === 404 ? 'Esa distribuidora no existe.' : 'No se pudo cargar la distribuidora.'}</Alerta>
        <VolverA a="/distribuidoras" texto="Distribuidoras" />
      </>
    );
  }
  const d = consulta.data;
  if (!d) return <Encabezado titulo="Distribuidora" subtitulo="Cargando…" />;
  const c = d.cumplimiento;
  const tono = colorCumplimiento(c.porcentaje);

  return (
    <>
      <VolverA a="/distribuidoras" texto="Distribuidoras" />
      <Encabezado
        titulo={d.nombre}
        subtitulo={
          <span className="flex flex-wrap items-center gap-2">
            <InsigniaServicio estado={d.estado} />
            <span>Cliente desde el {formatearFecha(d.servicioDesde)}</span>
          </span>
        }
      />

      {d.estado !== 'activa' && (
        <Alerta tipo="aviso">
          <strong>{d.estado === 'suspendida' ? 'Servicio suspendido' : 'Dada de baja'}</strong>
          {d.estadoCambiadoEn ? ` el ${formatearFechaHora(d.estadoCambiadoEn)}` : ''}: {d.estadoMotivo ?? 'sin motivo registrado'}. Nadie de esta distribuidora puede ingresar.
        </Alerta>
      )}

      <div className="flex flex-wrap gap-2">
        {d.estado === 'activa' ? (
          <>
            <Boton variante="secundario" onClick={() => setCambiando('suspendida')}>
              Suspender servicio
            </Boton>
            <Boton variante="secundario" onClick={() => setCambiando('baja')}>
              Dar de baja
            </Boton>
          </>
        ) : (
          <Boton onClick={() => setCambiando('activa')}>Reactivar servicio</Boton>
        )}
        <Boton variante="secundario" onClick={() => setConfirmandoRestablecer(true)}>
          Restablecer contraseña del administrador
        </Boton>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Tarjeta titulo="Suscripción" accion={<Boton variante="secundario" className="h-8 px-3" onClick={() => setEditandoSuscripcion(true)}>Editar</Boton>}>
          <dl className="m-0">
            <Dato etiqueta="Plan">{d.plan?.nombre}</Dato>
            <Dato etiqueta="Precio mensual">{d.precioMensual ? formatearMoneda(d.precioMensual) : null}</Dato>
            <Dato etiqueta="Vence el día">{d.diaVencimiento}</Dato>
          </dl>
        </Tarjeta>

        <Tarjeta titulo="Cumplimiento de pagos">
          <div className="flex flex-col gap-1">
            <span className={`text-[26px] font-semibold tracking-[-0.02em] ${tono === 'exito' ? 'text-exito' : tono === 'aviso' ? 'text-aviso' : tono === 'error' ? 'text-error' : 'text-apagado'}`}>{c.porcentaje === null ? '—' : `${c.porcentaje} %`}</span>
            <span className="text-[12.5px] text-apagado">{describirCumplimiento(c.porcentaje, c.cuotas)}</span>
          </div>
          <dl className="m-0">
            <Dato etiqueta="Pagadas a término">{c.pagadasATermino}</Dato>
            <Dato etiqueta="Pagadas con demora">{c.pagadasConDemora > 0 ? `${c.pagadasConDemora} (${c.demoraPromedioDias} días de demora promedio)` : '0'}</Dato>
            <Dato etiqueta="Impagas vencidas">{c.impagas > 0 ? `${c.impagas} · ${formatearMoneda(c.importeVencido)} · hasta ${c.diasDeAtrasoMaximo} días de atraso` : '0'}</Dato>
          </dl>
        </Tarjeta>

        <Tarjeta titulo="Datos de la distribuidora">
          <dl className="m-0">
            <Dato etiqueta="Razón social">{d.razonSocial}</Dato>
            <Dato etiqueta="CUIT">{d.cuit}</Dato>
            <Dato etiqueta="Condición frente al IVA">{d.condicionIva ? (CONDICIONES[d.condicionIva] ?? d.condicionIva) : null}</Dato>
            <Dato etiqueta="Domicilio">{d.domicilio && <EnlaceMapa direccion={d.domicilio} />}</Dato>
            <Dato etiqueta="Punto de venta">{d.puntoVenta}</Dato>
          </dl>
        </Tarjeta>

        <Tarjeta titulo="Uso del sistema">
          <dl className="m-0">
            <Dato etiqueta="Administrador">{d.adminEmail && <EnlaceEmail email={d.adminEmail} />}</Dato>
            <Dato etiqueta="Último ingreso">{d.ultimoAcceso ? formatearFechaHora(d.ultimoAcceso) : 'Nunca ingresó'}</Dato>
            <Dato etiqueta="Comercios activos">{d.comercios}</Dato>
            <Dato etiqueta="Pedidos este mes">{d.pedidosMes}</Dato>
            <Dato etiqueta="Facturación en ARCA">{d.delegacionVerificadaEn ? `Delegación verificada el ${formatearFecha(d.delegacionVerificadaEn)}` : 'Sin verificar'}</Dato>
          </dl>
        </Tarjeta>
      </div>

      <Tarjeta titulo="Cuotas del servicio" accion={<Boton variante="secundario" className="h-8 px-3" onClick={() => setEmitiendo(true)}>Emitir cuota</Boton>}>
        {d.cobros.length === 0 && <p className="m-0 text-[13px] text-apagado">Todavía no se emitió ninguna cuota{d.precioMensual ? '.' : ': la distribuidora no tiene precio mensual.'}</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
          {d.cobros.map((cobro) => (
            <li key={cobro.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-[180px] flex-1">
                <DescripcionCobro cobro={cobro} />
              </div>
              <ImporteCobro cobro={cobro} />
              <InsigniaCobro estado={cobro.estado} />
              <AccionesDeCobro cobro={cobro} onPagar={() => setPagando(cobro)} onAnular={() => setAnulando(cobro)} />
            </li>
          ))}
        </ul>
      </Tarjeta>

      {cambiando && <ModalEstado distribuidora={d} destino={cambiando} onCerrar={() => setCambiando(null)} />}
      {editandoSuscripcion && <ModalSuscripcion distribuidora={d} onCerrar={() => setEditandoSuscripcion(false)} />}
      {emitiendo && <ModalEmitirCuota distribuidora={d} onCerrar={() => setEmitiendo(false)} />}
      {pagando && <ModalPagarCobro cobro={pagando} onCerrar={() => setPagando(null)} />}
      {anulando && <ModalAnularCobro cobro={anulando} onCerrar={() => setAnulando(null)} />}
      {temporal && <ContrasenaTemporal nombre={temporal.nombre} email={temporal.email} password={temporal.password} onCerrar={() => setTemporal(null)} />}
      {confirmandoRestablecer && (
        <Modal titulo="Restablecer contraseña" etiqueta={d.nombre} onCerrar={() => setConfirmandoRestablecer(false)} ancho={460}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            Se genera una contraseña temporal nueva para <strong>{d.adminEmail}</strong> y se cierran sus sesiones. Tendrá que cambiarla al ingresar.
          </p>
          {restablecer.isError && <Alerta tipo="error">{mensajeDe(restablecer.error, 'No se pudo restablecer la contraseña.')}</Alerta>}
          <div className="flex justify-end gap-2 border-t border-linea pt-4">
            <Boton variante="secundario" onClick={() => setConfirmandoRestablecer(false)}>
              Cancelar
            </Boton>
            <Boton cargando={restablecer.isPending} onClick={() => restablecer.mutate()}>
              Generar contraseña temporal
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
