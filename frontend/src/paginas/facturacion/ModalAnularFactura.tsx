import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { anularFactura, type Factura } from '../../api/facturas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Modal } from '../../componentes/Modal';
import { formatearMoneda } from '../../utilidades/formato';

interface Props {
  factura: Pick<Factura, 'id' | 'tipo' | 'numeroCompleto' | 'importeTotal' | 'pedidoNumero' | 'comercio'>;
  onCerrar: () => void;
  /** La nota de crédito ya está emitida: `factura` es la factura anulada, con su nota de crédito. */
  onAnulada: (factura: Factura) => void | Promise<void>;
}

/**
 * Anular una factura electrónica: ARCA no deja borrar un comprobante autorizado, así que se emite una nota de crédito por el
 * mismo importe que lo compensa. Se pide el motivo, que queda registrado y se le informa al comercio.
 */
export function ModalAnularFactura({ factura, onCerrar, onAnulada }: Props) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const anular = useMutation({
    mutationFn: () => anularFactura(factura.id, motivo.trim()),
    onSuccess: onAnulada,
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo anular la factura. Revisá tu conexión e intentá de nuevo.'),
  });
  return (
    <Modal titulo="¿Anular la factura?" etiqueta={`Factura ${factura.tipo} ${factura.numeroCompleto} · ${formatearMoneda(factura.importeTotal, { centavos: true })}`} onCerrar={onCerrar} ancho={500}>
      <div className="flex flex-col gap-2 text-[13.5px] leading-relaxed text-tinta-2">
        <p className="m-0">
          Una factura emitida no se puede borrar: se emite una <strong>nota de crédito {factura.tipo}</strong> por el mismo importe que la compensa, y la factura queda marcada como anulada.
        </p>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[13px]">
          <li>
            El pedido #{factura.pedidoNumero} vuelve a «Por facturar»: podés emitir una factura nueva (por ejemplo, con los datos corregidos).
          </li>
          <li>{factura.comercio.nombre} recibe un aviso con el motivo y puede ver la nota de crédito en su cuenta.</li>
          <li>La deuda del comercio no cambia: el pedido sigue entregado.</li>
        </ul>
      </div>
      {error && <Alerta tipo="error">{error}</Alerta>}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="motivo-anulacion-factura" className="text-[12.5px] font-semibold text-tinta-2">
          Motivo
        </label>
        <input
          id="motivo-anulacion-factura"
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value);
            setError(null);
          }}
          maxLength={200}
          placeholder="Por ejemplo: CUIT del cliente mal cargado"
          className="h-10 w-full rounded-chico border border-borde bg-superficie px-3 text-[13.5px] focus:border-acento focus:outline-none"
        />
      </div>
      <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
        <Boton variante="secundario" onClick={onCerrar}>
          No, volver
        </Boton>
        <Boton className="bg-error hover:bg-[#c93a3f]" disabled={motivo.trim().length < 3} cargando={anular.isPending} onClick={() => anular.mutate()}>
          Sí, anular factura
        </Boton>
      </div>
    </Modal>
  );
}
