import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ErrorApi } from '../api/cliente';
import { paraRepetir, ultimoParaRepetir, type ParaRepetir } from '../api/pedidos';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { Modal } from '../componentes/Modal';
import { useCarrito, type ItemCarrito } from './ContextoCarrito';

const aItems = (r: ParaRepetir): ItemCarrito[] =>
  r.lineas.map((l) => ({
    productoId: l.productoId,
    nombre: l.nombre,
    codigo: l.codigo,
    imagenUrl: l.imagenUrl,
    unidadVenta: l.unidadVenta,
    unidadesPorBulto: l.unidadesPorBulto,
    precio: l.precio,
    alicuotaIva: l.alicuotaIva,
    disponibilidad: l.disponibilidad,
    cantidad: l.cantidad,
  }));

interface Props {
  /** Pedido a repetir; si no se indica, el último pedido del comercio. */
  pedidoId?: number;
  etiqueta?: string;
  variante?: 'primario' | 'secundario' | 'fantasma';
}

/**
 * Botón "Repetir pedido": carga en el carrito las líneas de un pedido anterior (con los precios y la
 * disponibilidad de hoy) y lleva a revisarlo. Si ya hay un pedido armado, pide confirmación antes de reemplazarlo.
 */
export function BotonRepetirPedido({ pedidoId, etiqueta = 'Repetir último pedido', variante = 'secundario' }: Props) {
  const carrito = useCarrito();
  const navegar = useNavigate();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const repetir = useMutation({
    mutationFn: () => (pedidoId ? paraRepetir(pedidoId) : ultimoParaRepetir()),
    onSuccess: (r) => {
      setConfirmando(false);
      if (!r.pedido || r.lineas.length === 0) {
        setError(r.pedido ? 'Ninguno de los productos de ese pedido está disponible hoy en el catálogo.' : 'Todavía no hiciste ningún pedido para repetir.');
        return;
      }
      carrito.reemplazar(aItems(r));
      navegar('/pedidos/nuevo', {
        state: { aviso: `Cargamos el pedido #${r.pedido.numero} con los precios de hoy. Revisalo antes de enviarlo.${r.omitidos.length ? ` Ya no están en el catálogo: ${r.omitidos.join(', ')}.` : ''}` },
      });
    },
    onError: (e) => {
      setConfirmando(false);
      setError(e instanceof ErrorApi ? e.message : 'No se pudo cargar el pedido. Intentá de nuevo.');
    },
  });

  return (
    <>
      <Boton variante={variante} cargando={repetir.isPending} onClick={() => (carrito.items.length > 0 ? setConfirmando(true) : repetir.mutate())}>
        {etiqueta}
      </Boton>
      {error && <Alerta tipo="aviso">{error}</Alerta>}
      {confirmando && (
        <Modal titulo="¿Reemplazar tu pedido actual?" etiqueta="Repetir pedido" onCerrar={() => setConfirmando(false)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            Ya tenés {carrito.items.length} {carrito.items.length === 1 ? 'producto' : 'productos'} en el pedido que estás armando. Si seguís, se reemplazan por los del pedido anterior.
          </p>
          <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
            <Boton variante="secundario" onClick={() => setConfirmando(false)}>
              Cancelar
            </Boton>
            <Boton cargando={repetir.isPending} onClick={() => repetir.mutate()}>
              Sí, reemplazar
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
