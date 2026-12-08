import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ErrorApi } from '../../api/cliente';
import {
  anularCobro,
  ETIQUETA_ESTADO_COBRO,
  ETIQUETA_ESTADO_SERVICIO,
  ETIQUETA_MEDIO_PAGO,
  pagarCobro,
  type CobroServicio,
  type EstadoCobro,
  type EstadoServicio,
  type MedioPagoServicio,
} from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Insignia } from '../../componentes/Insignia';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { formatearFecha, formatearMoneda } from '../../utilidades/formato';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** '2026-10' → 'octubre 2026' */
export function periodoLegible(periodo: string): string {
  const [anio, mes] = periodo.split('-');
  return `${MESES[Number(mes) - 1] ?? mes} ${anio}`;
}

export function Tarjeta({ titulo, children, accion }: { titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex min-w-0 flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[15px] font-semibold">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-linea-2 py-2 text-[13px] last:border-b-0">
      <dt className="shrink-0 text-apagado">{etiqueta}</dt>
      <dd className="m-0 text-right font-semibold break-words">{children === null || children === undefined || children === '' || children === false ? <span className="font-normal text-apagado">—</span> : children}</dd>
    </div>
  );
}

export function Indicador({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: string | undefined; tono?: 'exito' | 'error' | 'aviso' }) {
  const color = tono === 'exito' ? 'text-exito' : tono === 'error' ? 'text-error' : tono === 'aviso' ? 'text-aviso' : '';
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-3 sm:gap-1 sm:p-4">
      <span className="truncate text-[12px] text-apagado">{etiqueta}</span>
      <span className={`truncate text-[19px] font-semibold tracking-[-0.02em] sm:text-[24px] ${color}`}>{valor}</span>
      {detalle && <span className="text-[12px] text-apagado">{detalle}</span>}
    </div>
  );
}

const TONO_SERVICIO: Record<EstadoServicio, 'exito' | 'aviso' | 'error'> = { activa: 'exito', suspendida: 'aviso', baja: 'error' };
export function InsigniaServicio({ estado }: { estado: EstadoServicio }) {
  return <Insignia tono={TONO_SERVICIO[estado]}>{ETIQUETA_ESTADO_SERVICIO[estado]}</Insignia>;
}

const TONO_COBRO: Record<EstadoCobro, 'exito' | 'aviso' | 'error' | 'neutro'> = { pagado: 'exito', pendiente: 'aviso', vencido: 'error', anulado: 'neutro' };
export function InsigniaCobro({ estado }: { estado: EstadoCobro }) {
  return <Insignia tono={TONO_COBRO[estado]}>{ETIQUETA_ESTADO_COBRO[estado]}</Insignia>;
}

/** Texto corto con el cumplimiento: «100 % a término» o «sin cuotas vencidas todavía». */
export function describirCumplimiento(porcentaje: number | null, cuotas: number): string {
  if (porcentaje === null) return 'Sin cuotas vencidas todavía';
  return `${porcentaje} % a término (${cuotas} ${cuotas === 1 ? 'cuota' : 'cuotas'})`;
}

export function colorCumplimiento(porcentaje: number | null): 'exito' | 'aviso' | 'error' | undefined {
  if (porcentaje === null) return undefined;
  return porcentaje >= 90 ? 'exito' : porcentaje >= 60 ? 'aviso' : 'error';
}

/** Fila-resumen de una cuota (para listas): período, importe, vencimiento y estado. */
export function DescripcionCobro({ cobro, conDistribuidora }: { cobro: CobroServicio; conDistribuidora?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate text-[13.5px] font-semibold">{conDistribuidora ? `${cobro.distribuidora} · ` : ''}{periodoLegible(cobro.periodo)}</span>
      <span className="text-[11.5px] text-apagado">
        {cobro.estado === 'pagado' && cobro.pagadoEn
          ? `Pagada el ${formatearFecha(cobro.pagadoEn)}${cobro.medioPago ? ` · ${ETIQUETA_MEDIO_PAGO[cobro.medioPago]}` : ''}${cobro.referencia ? ` · ${cobro.referencia}` : ''}`
          : cobro.estado === 'anulado'
            ? `Anulada: ${cobro.anuladoMotivo ?? ''}`
            : cobro.estado === 'vencido'
              ? `Vencida el ${formatearFecha(cobro.fechaVencimiento)} · ${cobro.diasDeAtraso} ${cobro.diasDeAtraso === 1 ? 'día' : 'días'} de atraso`
              : `Vence el ${formatearFecha(cobro.fechaVencimiento)}`}
      </span>
    </div>
  );
}

export function ImporteCobro({ cobro }: { cobro: CobroServicio }) {
  return <span className={`text-[13.5px] font-semibold ${cobro.estado === 'anulado' ? 'text-apagado line-through' : ''}`}>{formatearMoneda(cobro.importe)}</span>;
}

function mensajeDe(error: unknown, porDefecto: string): string {
  return error instanceof ErrorApi ? error.message : porDefecto;
}

/** Registra que la distribuidora pagó una cuota del servicio. */
export function ModalPagarCobro({ cobro, onCerrar }: { cobro: CobroServicio; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const [medio, setMedio] = useState<MedioPagoServicio>('transferencia');
  const [referencia, setReferencia] = useState('');
  const pagar = useMutation({
    mutationFn: () => pagarCobro(cobro.id, { medio, referencia: referencia.trim() || null }),
    onSuccess: async () => {
      await Promise.all(['plataforma-cobros', 'plataforma-distribuidoras', 'plataforma-distribuidora', 'plataforma-resumen'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCerrar();
    },
  });
  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    pagar.mutate();
  };
  return (
    <Modal titulo="Registrar pago" etiqueta={`${cobro.distribuidora} · ${periodoLegible(cobro.periodo)}`} onCerrar={onCerrar} ancho={460}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13.5px] text-tinta-2">
          Importe de la cuota: <strong>{formatearMoneda(cobro.importe)}</strong>
        </p>
        {pagar.isError && <Alerta tipo="error">{mensajeDe(pagar.error, 'No se pudo registrar el pago.')}</Alerta>}
        <Selector etiqueta="Medio de pago" value={medio} onChange={(e) => setMedio(e.target.value as MedioPagoServicio)}>
          {(Object.keys(ETIQUETA_MEDIO_PAGO) as MedioPagoServicio[]).map((m) => (
            <option key={m} value={m}>
              {ETIQUETA_MEDIO_PAGO[m]}
            </option>
          ))}
        </Selector>
        <Campo etiqueta="Referencia" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={100} ayuda="Opcional: número de operación, comprobante…" autoComplete="off" />
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={pagar.isPending}>
            Registrar pago
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

/** Anula una cuota pendiente (por ejemplo, una bonificación o un error de emisión). */
export function ModalAnularCobro({ cobro, onCerrar }: { cobro: CobroServicio; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | undefined>();
  const anular = useMutation({
    mutationFn: () => anularCobro(cobro.id, motivo.trim()),
    onSuccess: async () => {
      await Promise.all(['plataforma-cobros', 'plataforma-distribuidoras', 'plataforma-distribuidora', 'plataforma-resumen'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCerrar();
    },
  });
  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    if (motivo.trim().length < 3) return setError('Contanos por qué se anula la cuota');
    anular.mutate();
  };
  return (
    <Modal titulo="Anular cuota" etiqueta={`${cobro.distribuidora} · ${periodoLegible(cobro.periodo)}`} onCerrar={onCerrar} ancho={460}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
          La cuota de <strong>{formatearMoneda(cobro.importe)}</strong> deja de contar como deuda. Queda registrada con el motivo y no se puede deshacer (si hace falta, se emite de nuevo).
        </p>
        {anular.isError && <Alerta tipo="error">{mensajeDe(anular.error, 'No se pudo anular la cuota.')}</Alerta>}
        <Campo etiqueta="Motivo" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(undefined); }} error={error} maxLength={300} autoComplete="off" />
        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={anular.isPending}>
            Anular cuota
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

/** Acciones de una cuota pendiente o vencida. */
export function AccionesDeCobro({ cobro, onPagar, onAnular }: { cobro: CobroServicio; onPagar: () => void; onAnular: () => void }) {
  if (cobro.estado !== 'pendiente' && cobro.estado !== 'vencido') return null;
  return (
    <div className="flex gap-2">
      <Boton className="h-8 px-3" onClick={onPagar} aria-label={`Registrar el pago de ${cobro.distribuidora} ${periodoLegible(cobro.periodo)}`}>
        Registrar pago
      </Boton>
      <Boton variante="secundario" className="h-8 px-3" onClick={onAnular} aria-label={`Anular la cuota de ${cobro.distribuidora} ${periodoLegible(cobro.periodo)}`}>
        Anular
      </Boton>
    </div>
  );
}
