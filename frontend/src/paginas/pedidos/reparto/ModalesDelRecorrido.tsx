import type { ParadaDeReparto } from '../../../api/mapas';
import { Boton } from '../../../componentes/Boton';
import { Modal } from '../../../componentes/Modal';

/** Confirmación de «Terminar recorrido»: lo no entregado vuelve a «por repartir» y se avisa a los comercios. */
export function ModalTerminar({ cantidad, cargando, onCerrar, onConfirmar }: { cantidad: number; cargando: boolean; onCerrar: () => void; onConfirmar: () => void }) {
  return (
    <Modal titulo="¿Terminar el recorrido?" onCerrar={onCerrar} ancho={440}>
      <p className="m-0 text-[13.5px] text-tinta-3">
        Los <strong>{cantidad}</strong> {cantidad === 1 ? 'pedido' : 'pedidos'} que todavía no entregaste vuelven a «por repartir» y se avisa a {cantidad === 1 ? 'su comercio' : 'sus comercios'} que el reparto se detuvo. Lo ya entregado no cambia. Podés volver a iniciar un recorrido cuando quieras.
      </p>
      <p className="m-0 text-[13px] text-apagado">Si solo querés un descanso, usá «Pausar recorrido»: no se avisa a nadie y retomás donde quedaste.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCerrar}>
          Seguir con el recorrido
        </Boton>
        <Boton className="bg-error hover:bg-[#c93a3f]" cargando={cargando} onClick={onConfirmar}>
          Sí, terminar
        </Boton>
      </div>
    </Modal>
  );
}

/** Confirmación de «Sacar del recorrido» una parada (durante la pausa). */
export function ModalQuitar({ parada, cargando, onCerrar, onConfirmar }: { parada: ParadaDeReparto; cargando: boolean; onCerrar: () => void; onConfirmar: () => void }) {
  return (
    <Modal titulo="¿Sacar este pedido del recorrido?" onCerrar={onCerrar} ancho={440}>
      <p className="m-0 text-[13.5px] text-tinta-3">
        <strong>{parada.comercio.nombre}</strong> (pedido #{parada.numero}) vuelve a «por repartir» y se le avisa que su pedido no sale por ahora. El resto del recorrido sigue igual. Si cambiás de idea, lo podés volver a sumar con la casilla y «Reanudar recorrido».
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCerrar}>
          No, dejarlo
        </Boton>
        <Boton className="bg-error hover:bg-[#c93a3f]" cargando={cargando} onClick={onConfirmar}>
          Sí, sacarlo
        </Boton>
      </div>
    </Modal>
  );
}
