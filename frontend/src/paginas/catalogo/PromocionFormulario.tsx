import type { Promocion } from '../../api/promociones';
import { Modal } from '../../componentes/Modal';
import { PromocionUnoForm } from './PromocionUnoForm';
import { PromocionVariosForm } from './PromocionVariosForm';

interface Props {
  /** Edición de una oferta suelta. */
  promocion?: Promocion | undefined;
  /** Edición de una promoción de varios productos (todas las ofertas del lote). */
  grupo?: Promocion[] | undefined;
  onCerrar: () => void;
  onGuardado: (promociones: Promocion[]) => void | Promise<void>;
}

/** Editar una promoción ya creada (las nuevas se arman en su propia pantalla, `/promociones/nueva`). */
export function PromocionFormulario({ promocion, grupo, onCerrar, onGuardado }: Props) {
  if (!promocion && !grupo) return null;
  return (
    <Modal
      titulo={grupo ? 'Editar promoción' : 'Editar oferta'}
      etiqueta={promocion?.producto.nombre ?? (grupo ? (grupo[0]?.titulo ?? `${grupo.length} productos`) : undefined)}
      onCerrar={onCerrar}
      ancho={520}
    >
      {grupo ? <PromocionVariosForm grupo={grupo} onCerrar={onCerrar} onGuardado={onGuardado} /> : <PromocionUnoForm promocion={promocion!} onCerrar={onCerrar} onGuardado={onGuardado} />}
    </Modal>
  );
}
