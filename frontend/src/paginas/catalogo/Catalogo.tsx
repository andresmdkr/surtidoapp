import { useAuth } from '../../auth/ContextoAuth';
import { CatalogoComercio } from './CatalogoComercio';
import { CatalogoGestion } from './CatalogoGestion';

/** Quien puede gestionar productos ve la administración; el resto, el catálogo para armar pedidos. */
export function Catalogo() {
  const { tiene } = useAuth();
  return tiene('productos:gestionar') ? <CatalogoGestion /> : <CatalogoComercio />;
}
