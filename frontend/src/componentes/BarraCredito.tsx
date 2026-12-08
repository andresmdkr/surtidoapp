import type { Cuenta } from '../api/comercios';
import { formatearMoneda } from '../utilidades/formato';

/** Texto del límite de crédito: "Sin tope", "Solo contado" o el monto. */
export function describirLimite(limite: string | null): string {
  if (limite === null) return 'Sin tope';
  if (Number(limite) === 0) return 'Solo contado';
  return formatearMoneda(limite);
}

/**
 * Cuánto del crédito usa un comercio: barra que se llena con la deuda y cambia de color al acercarse
 * (naranja) o pasarse (rojo) del límite.
 */
export function BarraCredito({ cuenta, compacta = false }: { cuenta: Cuenta; compacta?: boolean }) {
  const saldo = Number(cuenta.saldo);
  const limite = cuenta.limiteCredito === null ? null : Number(cuenta.limiteCredito);

  if (limite === null || limite === 0) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-[13.5px] font-semibold">{formatearMoneda(saldo)}</span>
        <span className="text-[11.5px] text-apagado">{limite === null ? 'Sin tope de crédito' : 'Solo contado'}</span>
      </div>
    );
  }
  const proporcion = saldo / limite;
  const color = proporcion > 1 ? 'bg-error' : proporcion >= 0.8 ? 'bg-aviso' : 'bg-acento';
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline gap-1.5 text-[13.5px] font-semibold">
        {formatearMoneda(saldo)}
        {!compacta && <span className="text-[11.5px] font-normal text-apagado">de {formatearMoneda(limite)}</span>}
      </span>
      <div role="meter" aria-label="Crédito utilizado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(proporcion * 100))} className="h-1.5 w-full overflow-hidden rounded-full bg-suave">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, Math.max(saldo > 0 ? 3 : 0, proporcion * 100))}%` }} />
      </div>
      {compacta && <span className="text-[11px] text-apagado">Límite {formatearMoneda(limite)}</span>}
    </div>
  );
}
