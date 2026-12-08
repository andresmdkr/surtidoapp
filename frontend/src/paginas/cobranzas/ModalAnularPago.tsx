import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { anularPago, type Pago } from '../../api/cobranzas';
import { Boton } from '../../componentes/Boton';
import { Modal } from '../../componentes/Modal';
import { formatearMoneda } from '../../utilidades/formato';

interface Props {
  pago: Pick<Pago, 'id' | 'monto'>;
  onCerrar: () => void;
  /** Se anuló: quien lo abrió refresca sus datos y avisa. */
  onAnulado: () => void | Promise<void>;
  /** No se pudo anular (por ejemplo, ya estaba anulado): el modal se cierra y se muestra el motivo. */
  onError: (mensaje: string) => void;
}

/** Pide el motivo y anula un pago. Lo usan la cuenta del comercio y el aviso de «pago registrado». */
export function ModalAnularPago({ pago, onCerrar, onAnulado, onError }: Props) {
  const [motivo, setMotivo] = useState('');
  const anular = useMutation({
    mutationFn: () => anularPago(pago.id, motivo.trim()),
    onSuccess: onAnulado,
    onError: (e) => onError(e instanceof ErrorApi ? e.message : 'No se pudo anular el pago. Intentá de nuevo.'),
  });
  return (
    <Modal titulo="¿Anular el pago?" etiqueta={`Pago de ${formatearMoneda(pago.monto, { centavos: true })}`} onCerrar={onCerrar} ancho={460}>
      <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">El pago no se borra: queda marcado como anulado con su motivo y la deuda vuelve a quedar pendiente.</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="motivo-anulacion" className="text-[12.5px] font-semibold text-tinta-2">
          Motivo
        </label>
        <input
          id="motivo-anulacion"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={300}
          placeholder="Por ejemplo: se cargó al comercio equivocado"
          className="h-10 w-full rounded-chico border border-borde bg-superficie px-3 text-[13.5px] focus:border-acento focus:outline-none"
        />
      </div>
      <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
        <Boton variante="secundario" onClick={onCerrar}>
          No, volver
        </Boton>
        <Boton className="bg-error hover:bg-[#c93a3f]" disabled={motivo.trim().length < 3} cargando={anular.isPending} onClick={() => anular.mutate()}>
          Sí, anular pago
        </Boton>
      </div>
    </Modal>
  );
}
