import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { ETIQUETA_MEDIO, registrarPago, type CuentaComercio, type MedioPago, type Pago } from '../../api/cobranzas';
import type { Comercio } from '../../api/comercios';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { SelectorComercio } from '../../componentes/SelectorComercio';
import { formatearMoneda, parsearImporte } from '../../utilidades/formato';

const nuevaClave = (): string => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

interface Props {
  /** Si se indica, el pago es para ese comercio; si no, se elige uno. */
  comercio?: { id: number; nombre: string };
  /** Deuda actual del comercio, para sugerir el monto. */
  saldoSugerido?: string;
  onCerrar: () => void;
  onRegistrado: (resultado: { pago: Pago; cuenta: CuentaComercio }) => void;
}

/** Registra un cobro. Cada vez que se abre lleva su propia clave: tocar dos veces "Registrar" no cobra dos veces. */
export function ModalPago({ comercio, saldoSugerido, onCerrar, onRegistrado }: Props) {
  const [clave] = useState(nuevaClave);
  const [elegido, setElegido] = useState<Comercio | null>(null);
  const comercioId = comercio ? String(comercio.id) : elegido ? String(elegido.id) : '';
  // El monto empieza vacío (quien cobra escribe lo que le dieron); la deuda se ofrece como atajo, no se completa sola.
  const [monto, setMonto] = useState('');
  const deuda = Number((comercio ? saldoSugerido : elegido?.cuenta?.saldo) ?? 0);
  const [medio, setMedio] = useState<MedioPago>('efectivo');
  const [referencia, setReferencia] = useState('');
  const [errores, setErrores] = useState<{ comercio?: string; monto?: string }>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const registrar = useMutation({
    mutationFn: () => registrarPago({ comercioId: Number(comercioId), monto: parsearImporte(monto)!, medio, referencia: referencia.trim() || null, claveIdempotencia: clave }),
    onSuccess: onRegistrado,
    onError: (e) => setErrorGeneral(e instanceof ErrorApi ? e.message : 'No se pudo registrar el pago. Revisá tu conexión e intentá de nuevo.'),
  });

  const enviar = (evento: FormEvent): void => {
    evento.preventDefault();
    const nuevos: typeof errores = {};
    if (!comercioId) nuevos.comercio = 'Elegí el comercio que pagó';
    const importe = parsearImporte(monto);
    if (!importe) nuevos.monto = 'Ingresá un importe válido, por ejemplo 15000 o 15.000,50';
    else if (Number(importe) <= 0) nuevos.monto = 'El importe tiene que ser mayor a cero';
    setErrores(nuevos);
    setErrorGeneral(null);
    if (Object.keys(nuevos).length === 0) registrar.mutate();
  };

  return (
    <Modal titulo="Registrar un pago" etiqueta={comercio?.nombre ?? 'Cobranzas'} onCerrar={onCerrar} ancho={480}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errorGeneral && <Alerta tipo="error">{errorGeneral}</Alerta>}

        {!comercio && (
          <SelectorComercio
            valor={elegido}
            error={errores.comercio}
            onElegir={setElegido}
          />
        )}

        <Campo etiqueta="Monto cobrado" inputMode="decimal" placeholder="$ 0" value={monto} onChange={(e) => setMonto(e.target.value)} error={errores.monto} ayuda={saldoSugerido && Number(saldoSugerido) > 0 ? `Debe ${formatearMoneda(saldoSugerido, { centavos: true })}. Si paga de más, queda como saldo a favor.` : undefined} />
        {deuda > 0 && (
          <button type="button" onClick={() => setMonto(String(deuda).replace('.', ','))} className="-mt-2.5 w-fit cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-acento hover:underline">
            Cobrar toda la deuda ({formatearMoneda(deuda, { centavos: true })})
          </button>
        )}
        <Selector etiqueta="Medio de pago" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
          {(Object.keys(ETIQUETA_MEDIO) as MedioPago[]).map((m) => (
            <option key={m} value={m}>{ETIQUETA_MEDIO[m]}</option>
          ))}
        </Selector>
        <Campo etiqueta="Referencia (opcional)" maxLength={100} placeholder="Nº de transferencia, recibo…" value={referencia} onChange={(e) => setReferencia(e.target.value)} />

        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" cargando={registrar.isPending}>Registrar pago</Boton>
        </div>
      </form>
    </Modal>
  );
}
