import { useAuth } from '../../auth/ContextoAuth';
import { GestionPedidos } from './GestionPedidos';
import { HojaDeReparto } from './HojaDeReparto';
import { MisPedidos } from './MisPedidos';

/** Comercio: su historial. Preventista: los pedidos de su cartera. Repartidor: lo que tiene para llevar. Resto del personal: bandeja de gestión. */
export function PedidosPagina() {
  const { perfil, tiene } = useAuth();
  if (perfil?.rol === 'comercio') return <MisPedidos />;
  if (perfil?.rol === 'preventista') return <MisPedidos deCartera />;
  if (perfil?.rol === 'repartidor' && !tiene('pedidos:gestionar')) return <HojaDeReparto />;
  return <GestionPedidos />;
}
