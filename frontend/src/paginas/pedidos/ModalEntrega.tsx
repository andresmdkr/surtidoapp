import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { ETIQUETA_MEDIO, registrarPago, type MedioPago } from '../../api/cobranzas';
import type { ParadaDeReparto } from '../../api/mapas';
import { entregarPedido } from '../../api/pedidos';
import { useAuth } from '../../auth/ContextoAuth';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { formatearMoneda, parsearImporte } from '../../utilidades/formato';

const nuevaClave = (): string => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

export interface ResultadoEntrega {
  numero: number;
  /** Importe cobrado en el momento (null = se dejó en la cuenta del comercio). */
  cobrado: string | null;
  medio: MedioPago | null;
  /** Si se entregó pero el cobro no se pudo registrar, el motivo. */
  errorDeCobro: string | null;
}

interface Props {
  parada: ParadaDeReparto;
  onCerrar: () => void;
  onHecho: (resultado: ResultadoEntrega) => void;
  onError: (error: unknown) => void;
}

/**
 * Confirma una entrega. Por defecto el importe queda en la cuenta del comercio (lo paga después); si lo cobra en la puerta,
 * se registra el pago ahí mismo, con su monto y medio. Si la entrega sale bien pero el cobro falla, la entrega no se deshace:
 * se avisa para registrar el pago desde Cobranzas.
 */
export function ModalEntrega({ parada, onCerrar, onHecho, onError }: Props) {
  const { tiene } = useAuth();
  const puedeCobrar = tiene('pagos:registrar');
  const [clave] = useState(nuevaClave);
  const [cobrar, setCobrar] = useState(false);
  const [monto, setMonto] = useState(String(Number(parada.total)).replace('.', ','));
  const [medio, setMedio] = useState<MedioPago>('efectivo');
  const [referencia, setReferencia] = useState('');
  const [errorMonto, setErrorMonto] = useState<string | undefined>(undefined);

  const confirmar = useMutation({
    mutationFn: async (): Promise<ResultadoEntrega> => {
      const importe = cobrar ? parsearImporte(monto) : null;
      const entregado = await entregarPedido(parada.pedidoId);
      if (!importe) return { numero: entregado.numero, cobrado: null, medio: null, errorDeCobro: null };
      try {
        await registrarPago({ comercioId: parada.comercio.id, monto: importe, medio, referencia: referencia.trim() || null, claveIdempotencia: clave });
        return { numero: entregado.numero, cobrado: importe, medio, errorDeCobro: null };
      } catch (e) {
        return { numero: entregado.numero, cobrado: null, medio: null, errorDeCobro: e instanceof ErrorApi ? e.message : 'No se pudo registrar el cobro.' };
      }
    },
    onSuccess: onHecho,
    onError,
  });

  const enviar = (): void => {
    if (cobrar) {
      const importe = parsearImporte(monto);
      if (!importe || Number(importe) <= 0) {
        setErrorMonto('Ingresá un importe válido, por ejemplo 15000 o 15.000,50');
        return;
      }
    }
    setErrorMonto(undefined);
    confirmar.mutate();
  };

  return (
    <Modal titulo="¿Entregaste este pedido?" onCerrar={onCerrar} ancho={440}>
      <p className="m-0 text-[14px] text-tinta-3">
        Pedido #{parada.numero} para <strong>{parada.comercio.nombre}</strong> por <strong>{formatearMoneda(parada.total)}</strong>. Al confirmar se descuenta el stock y se carga la deuda en la cuenta del comercio.
      </p>

      {puedeCobrar && (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold text-tinta-2">¿Cómo queda el pago?</legend>
          <label className="flex min-h-11 items-start gap-2.5 rounded-chico border border-borde p-3 text-[14px]">
            <input type="radio" name="pago" checked={!cobrar} onChange={() => setCobrar(false)} className="mt-0.5 size-4 shrink-0 accent-acento" />
            <span>
              <strong>Dejarlo en su cuenta</strong>
              <span className="block text-[12.5px] text-apagado">Lo paga después: se suma a lo que debe.</span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-2.5 rounded-chico border border-borde p-3 text-[14px]">
            <input type="radio" name="pago" checked={cobrar} onChange={() => setCobrar(true)} className="mt-0.5 size-4 shrink-0 accent-acento" />
            <span>
              <strong>Cobrarlo ahora</strong>
              <span className="block text-[12.5px] text-apagado">Registrás el pago acá mismo.</span>
            </span>
          </label>
        </fieldset>
      )}

      {puedeCobrar && cobrar && (
        <div className="flex flex-col gap-3">
          <Campo etiqueta="Monto cobrado" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} error={errorMonto} ayuda="Si paga de más, queda como saldo a favor. Si paga menos, el resto queda como deuda." />
          <Selector etiqueta="Medio de pago" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
            {(Object.keys(ETIQUETA_MEDIO) as MedioPago[]).map((m) => (
              <option key={m} value={m}>
                {ETIQUETA_MEDIO[m]}
              </option>
            ))}
          </Selector>
          <Campo etiqueta="Referencia (opcional)" maxLength={100} placeholder="Nº de transferencia, recibo…" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCerrar}>
          Todavía no
        </Boton>
        <Boton variante="exito" cargando={confirmar.isPending} onClick={enviar}>
          {cobrar ? 'Entregado y cobrado' : 'Sí, entregado'}
        </Boton>
      </div>
    </Modal>
  );
}
