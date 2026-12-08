import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { cuentaDeComercio, movimientosDeComercio, pagosDeComercio, type Pago } from '../../api/cobranzas';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { VolverA } from '../../componentes/VolverA';
import { Encabezado } from '../../layout/Encabezado';
import { formatearMoneda } from '../../utilidades/formato';
import { ModalAnularPago } from './ModalAnularPago';
import { ModalPago } from './ModalPago';
import { VistaCuenta } from './VistaCuenta';

/** Cuenta corriente de un comercio vista por la distribuidora: cobrar, anular pagos y ver el libro. */
export function CuentaComercioPagina() {
  const id = Number(useParams().id);
  const { tiene } = useAuth();
  const cliente = useQueryClient();
  const [pagina, setPagina] = useState(1);
  const [cobrando, setCobrando] = useState(false);
  const [anulando, setAnulando] = useState<Pago | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string; pago?: Pago } | null>(null);

  const valido = Number.isInteger(id);
  const cuenta = useQuery({ queryKey: ['cobranzas', 'cuenta', id], queryFn: () => cuentaDeComercio(id), enabled: valido });
  const movimientos = useQuery({ queryKey: ['cobranzas', 'movimientos', id, pagina], queryFn: () => movimientosDeComercio(id, pagina), enabled: valido });
  const pagos = useQuery({ queryKey: ['cobranzas', 'pagos', id], queryFn: () => pagosDeComercio(id), enabled: valido });

  const refrescar = (): Promise<void> => Promise.all(['cobranzas', 'comercios', 'pedidos'].map((c) => cliente.invalidateQueries({ queryKey: [c] }))).then(() => undefined);

  if (cuenta.isLoading) return <p role="status" className="text-[13px] text-apagado">Cargando cuenta…</p>;
  if (cuenta.isError || !cuenta.data) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
        <h1 className="m-0 font-serif text-[26px] font-medium">{cuenta.error instanceof ErrorApi && cuenta.error.estado === 404 ? 'No encontramos ese comercio' : 'No se pudo cargar la cuenta'}</h1>
        <Link to="/cobranzas" className="text-[13px] font-semibold">Volver a cobranzas</Link>
      </div>
    );
  }
  const c = cuenta.data;

  return (
    <>
      <VolverA a="/cobranzas" texto="Cobranzas" />
      <Encabezado
        titulo={c.comercio.nombre}
        subtitulo={tiene('comercios:ver') ? <Link to={`/comercios/${c.comercio.id}`}>Ver datos del comercio</Link> : 'Cuenta corriente'}
      />
      {tiene('pagos:registrar') && (
        <div>
          <Boton onClick={() => setCobrando(true)}>Registrar pago</Boton>
        </div>
      )}
      {aviso && (
        <Alerta tipo={aviso.tipo} accion={aviso.pago && tiene('pagos:anular') ? <Boton variante="secundario" className="h-8 px-3 whitespace-nowrap" aria-label="Anular el pago recién registrado" onClick={() => setAnulando(aviso.pago!)}>Anular pago</Boton> : undefined}>
          {aviso.texto}
        </Alerta>
      )}

      <VistaCuenta cuenta={c} movimientos={movimientos.data} cargandoMovimientos={movimientos.isLoading} pagina={pagina} onPagina={setPagina} pagos={pagos.data?.datos} {...(tiene('pagos:anular') ? { onAnular: setAnulando } : {})} />

      {cobrando && (
        <ModalPago
          comercio={c.comercio}
          saldoSugerido={c.saldo}
          onCerrar={() => setCobrando(false)}
          onRegistrado={async ({ pago, cuenta: nueva }) => {
            setCobrando(false);
            setAviso({ tipo: 'exito', pago, texto: `Pago de ${formatearMoneda(pago.monto, { centavos: true })} registrado. ${Number(nueva.saldo) < 0 ? `Quedó ${formatearMoneda(Math.abs(Number(nueva.saldo)), { centavos: true })} a favor.` : `Saldo actual: ${formatearMoneda(nueva.saldo, { centavos: true })}.`}` });
            await refrescar();
          }}
        />
      )}

      {anulando && (
        <ModalAnularPago
          pago={anulando}
          onCerrar={() => setAnulando(null)}
          onAnulado={async () => {
            setAnulando(null);
            setAviso({ tipo: 'exito', texto: 'Pago anulado. La deuda que cubría volvió a quedar pendiente.' });
            await refrescar();
          }}
          onError={(mensaje) => {
            setAnulando(null);
            setAviso({ tipo: 'error', texto: mensaje });
            void refrescar();
          }}
        />
      )}
    </>
  );
}
