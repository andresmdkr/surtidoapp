import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { avisarProblemaDeDeposito, type PedidoDetalle } from '../../api/pedidos';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Modal } from '../../componentes/Modal';
import { Miniatura } from '../../componentes/PedidosUi';

interface Props {
  pedido: PedidoDetalle;
  onCerrar: () => void;
  onHecho: (advertencias: string[]) => void;
}

/**
 * El depósito cuenta lo que hay de cada producto y avisa que no alcanza. El sistema ajusta el stock a lo contado
 * (queda en el historial con el número de pedido) y devuelve el pedido a revisión para que lo resuelvan ventas o
 * administración: el depósito no decide qué pasa con el pedido. Solo se avisa de este pedido: si otros confirmados reservan
 * más de lo contado, ellos siguen confirmados y se avisa (como advertencia) que se cuente de nuevo al prepararlos.
 */
export function ModalProblemaDeposito({ pedido: p, onCerrar, onHecho }: Props) {
  const [conteos, setConteos] = useState<Record<number, string>>({});
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);

  const enviar = useMutation({
    mutationFn: () =>
      avisarProblemaDeDeposito(p.id, {
        lineas: p.lineas.filter((l) => /^\d{1,4}$/.test(conteos[l.id] ?? '')).map((l) => ({ lineaId: l.id, stockContado: Number(conteos[l.id]) })),
        nota: nota.trim() || null,
      }),
    onSuccess: (resultado) => onHecho(resultado.advertencias ?? []),
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo avisar el problema. Intentá de nuevo.'),
  });

  const cargadas = p.lineas.filter((l) => /^\d{1,4}$/.test(conteos[l.id] ?? ''));
  const faltan = cargadas.filter((l) => Number(conteos[l.id]) < l.cantidad);

  const confirmar = (): void => {
    if (faltan.length === 0) {
      setError('Contá lo que hay de al menos un producto que no alcance para el pedido.');
      return;
    }
    setError(null);
    enviar.mutate();
  };

  return (
    <Modal titulo="Avisar un problema de stock" etiqueta={`Pedido #${p.numero}`} onCerrar={onCerrar} ancho={520}>
      <p className="m-0 text-[13.5px] text-tinta-3">
        Escribí cuántas unidades <strong>hay realmente</strong> de los productos que no alcanzan. El stock se ajusta a lo que contaste y el pedido vuelve a revisión para que lo resuelvan ventas o administración.
      </p>
      {error && <Alerta tipo="error">{error}</Alerta>}

      <ul className="m-0 flex list-none flex-col divide-y divide-linea-2 p-0">
        {p.lineas.map((l) => {
          const valor = conteos[l.id] ?? '';
          const noAlcanza = /^\d{1,4}$/.test(valor) && Number(valor) < l.cantidad;
          return (
            <li key={l.id} className="flex items-center gap-3 py-2.5">
              <Miniatura url={l.producto.imagenUrl} nombre={l.producto.nombre} tamano={36} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[14px] font-semibold">{l.producto.nombre}</span>
                <span className="text-[12px] text-apagado">
                  Pedido: <strong className="text-tinta-2">{l.cantidad}</strong>
                  {noAlcanza && <span className="font-semibold text-error"> · faltan {l.cantidad - Number(valor)}</span>}
                </span>
              </div>
              <input
                inputMode="numeric"
                placeholder="Hay"
                aria-label={`Cantidad que hay de ${l.producto.nombre}`}
                value={valor}
                onChange={(e) => setConteos((c) => ({ ...c, [l.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                className="h-11 w-20 rounded-chico border border-borde bg-superficie text-center text-[15px] font-semibold focus:border-acento focus:outline-none lg:h-9 lg:text-[13.5px]"
              />
            </li>
          );
        })}
      </ul>

      <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-tinta-2">
        Nota (opcional)
        <input
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          maxLength={300}
          placeholder="Por ejemplo: caja dañada, no llegó la reposición…"
          className="h-11 w-full rounded-chico border border-borde bg-superficie px-3 text-[15px] font-normal text-tinta focus:border-acento focus:outline-none lg:h-10 lg:text-[13.5px]"
        />
      </label>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton cargando={enviar.isPending} onClick={confirmar}>
          Avisar y devolver a revisión
        </Boton>
      </div>
    </Modal>
  );
}
