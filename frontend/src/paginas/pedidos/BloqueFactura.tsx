import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorApi } from '../../api/cliente';
import { facturarPedido, listarFacturas } from '../../api/facturas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { BotonPdf } from '../facturacion/FacturacionPagina';
import { ModalAnularFactura } from '../facturacion/ModalAnularFactura';

/** En un pedido entregado: la factura emitida (con su PDF) o el botón para emitirla. Solo para el personal. */
export function BloqueFactura({ pedidoId, numero }: { pedidoId: number; numero: number }) {
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [anulando, setAnulando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const facturas = useQuery({ queryKey: ['facturas', 'pedido', pedidoId], queryFn: () => listarFacturas({ buscar: String(numero), limite: 20 }), enabled: tiene('facturas:ver_todas') });
  const emitir = useMutation({
    mutationFn: () => facturarPedido(pedidoId),
    onSuccess: async () => {
      setError(null);
      await Promise.all(['facturas', 'facturacion'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
    },
    onError: (e) => setError(e instanceof ErrorApi ? e.message : 'No se pudo emitir la factura.'),
  });

  if (!tiene('facturas:ver_todas')) return null;
  const delPedido = facturas.data?.datos.filter((f) => f.pedidoId === pedidoId) ?? [];
  const factura = delPedido.find((f) => f.estado === 'emitida');
  const anuladas = delPedido.filter((f) => f.estado === 'anulada');
  return (
    <section aria-label="Factura" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <h2 className="m-0 text-[15px] font-semibold">Factura</h2>
      {error && <Alerta tipo="error">{error}</Alerta>}
      {aviso && <Alerta tipo="exito">{aviso}</Alerta>}
      {factura ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="seleccionable text-[13px]">Factura {factura.tipo} {factura.numeroCompleto} · CAE {factura.cae}</span>
          <div className="flex flex-wrap items-center gap-2">
            <BotonPdf factura={factura} />
            {tiene('facturas:emitir') && (
              <Boton variante="fantasma" className="h-8 px-3 text-error hover:bg-error-fondo" aria-label={`Anular la factura ${factura.numeroCompleto}`} onClick={() => setAnulando(true)}>
                Anular
              </Boton>
            )}
          </div>
        </div>
      ) : facturas.data ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] text-apagado">Este pedido todavía no tiene factura.</span>
          {tiene('facturas:emitir') && <Boton cargando={emitir.isPending} onClick={() => emitir.mutate()}>Emitir factura</Boton>}
        </div>
      ) : null}
      {anuladas.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-linea pt-3 text-[12.5px] text-apagado">
          <span>
            Factura {a.tipo} {a.numeroCompleto} <strong className="text-error">anulada</strong>
            {a.notaCredito ? ` con la nota de crédito ${a.notaCredito.numeroCompleto}` : ''}
            {a.motivoAnulacion ? `. Motivo: ${a.motivoAnulacion}` : ''}
          </span>
          {a.notaCredito && <BotonPdf factura={a.notaCredito} comprobante="la nota de crédito" texto="Nota de crédito" />}
        </div>
      ))}
      {anulando && factura && (
        <ModalAnularFactura
          factura={factura}
          onCerrar={() => setAnulando(false)}
          onAnulada={async (anulada) => {
            setAnulando(false);
            setAviso(`Factura anulada con la nota de crédito ${anulada.notaCredito?.numeroCompleto ?? ''}. Ya podés emitir una nueva.`);
            await Promise.all(['facturas', 'facturacion'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
          }}
        />
      )}
    </section>
  );
}
