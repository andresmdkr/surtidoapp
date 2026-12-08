import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { editarLote, quitarImagenDePromocion, subirImagenDePromocion, type Promocion } from '../../api/promociones';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { CampoDeAfiche } from '../../componentes/CampoDeAfiche';
import { hoyArgentina } from '../../utilidades/dias';
import { CamposDeVigencia } from './CamposDeVigencia';

const DESCUENTOS_RAPIDOS = [5, 10, 15, 20, 25, 30] as const;

const aNumero = (texto: string): number => Number(texto.trim().replace(',', '.'));
const descuentoValido = (texto: string): boolean => texto.trim() !== '' && Number.isFinite(aNumero(texto)) && aNumero(texto) >= 1 && aNumero(texto) <= 95;

type Errores = Partial<Record<'descuento' | 'titulo' | 'desde' | 'hasta' | 'general', string>>;

interface Props {
  /** Todas las ofertas del lote que se edita. */
  grupo: Promocion[];
  onCerrar: () => void;
  onGuardado: (promociones: Promocion[]) => void | Promise<void>;
}

/** Editar una promoción de varios productos: nombre, descuento (recalcula cada precio), fechas y afiche, para todos a la vez. */
export function PromocionVariosForm({ grupo, onCerrar, onGuardado }: Props) {
  const hoy = hoyArgentina();
  const lote = grupo[0]!.lote!;
  const descuentos = new Set(grupo.map((p) => p.descuento));
  const [titulo, setTitulo] = useState(grupo[0]!.titulo ?? '');
  const [descuento, setDescuento] = useState(descuentos.size === 1 ? String(grupo[0]!.descuento) : '');
  const [desde, setDesde] = useState(grupo[0]!.desde);
  const [hasta, setHasta] = useState(grupo[0]!.hasta);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitar, setQuitar] = useState(false);
  const [errores, setErrores] = useState<Errores>({});
  const pct = descuentoValido(descuento) ? aNumero(descuento) : null;
  const limpiar = (campo: keyof Errores): void => setErrores((e) => ({ ...e, [campo]: undefined, general: undefined }));

  const guardar = useMutation({
    mutationFn: async () => {
      let lista = await editarLote(lote, { titulo: titulo.trim() || null, ...(pct !== null ? { descuento: pct } : {}), desde, hasta });
      if (archivo) lista = await subirImagenDePromocion({ lote }, archivo);
      else if (quitar && grupo[0]!.imagenUrl) lista = await quitarImagenDePromocion({ lote });
      return lista;
    },
    onSuccess: (lista) => onGuardado(lista),
    onError: (e) => {
      if (e instanceof ErrorApi) {
        const porCampo: Errores = {};
        for (const d of e.detalles ?? []) {
          if (d.campo === 'descuento') porCampo.descuento = d.mensaje;
          else if (d.campo === 'desde' || d.campo === 'hasta' || d.campo === 'titulo') porCampo[d.campo] = d.mensaje;
        }
        setErrores({ ...porCampo, general: e.message });
      } else setErrores({ general: 'No se pudo guardar la promoción. Intentá de nuevo.' });
    },
  });

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    const nuevos: Errores = {};
    if (descuento.trim() !== '' && pct === null) nuevos.descuento = 'Tiene que ser entre 1 y 95';
    if (!desde) nuevos.desde = 'Indicá desde cuándo';
    if (!hasta) nuevos.hasta = 'Indicá hasta cuándo';
    else if (desde && hasta < desde) nuevos.hasta = 'No puede ser antes del inicio';
    else if (hasta < hoy) nuevos.hasta = 'La fecha de fin ya pasó';
    setErrores(nuevos);
    if (Object.keys(nuevos).length === 0) guardar.mutate();
  };

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

      <Campo etiqueta="Nombre de la promoción (opcional)" maxLength={80} placeholder="Ej.: Semana Coca-Cola" value={titulo} onChange={(e) => setTitulo(e.target.value)} error={errores.titulo} ayuda="Es el nombre que ve el comercio." />

      <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[13px] text-tinta-2">
        Esta promoción abarca <strong>{grupo.length} productos</strong>
        {descuentos.size > 1 ? ' con distintos descuentos (porque cambiaron sus precios)' : ''}. Si cambiás el descuento, se recalcula el precio de cada uno.
      </p>

      <div className="flex flex-col gap-2">
        <Campo etiqueta="Descuento (%)" inputMode="decimal" placeholder="Ej.: 15" value={descuento} onChange={(e) => { setDescuento(e.target.value); limpiar('descuento'); }} error={errores.descuento} ayuda="Vacío = no cambiar los precios." />
        <div role="group" aria-label="Descuentos frecuentes" className="flex flex-wrap items-center gap-2">
          {DESCUENTOS_RAPIDOS.map((d) => {
            const elegido = pct === d;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={elegido}
                onClick={() => {
                  setDescuento(String(d));
                  limpiar('descuento');
                }}
                className={`h-8 cursor-pointer rounded-full border px-3 text-[12.5px] font-medium transition-colors ${elegido ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
              >
                {d}%
              </button>
            );
          })}
        </div>
      </div>

      <CamposDeVigencia
        desde={desde}
        hasta={hasta}
        hoy={hoy}
        errorDesde={errores.desde}
        errorHasta={errores.hasta}
        onDesde={(f) => {
          setDesde(f);
          limpiar('desde');
        }}
        onHasta={(f) => {
          setHasta(f);
          limpiar('hasta');
        }}
      />

      <CampoDeAfiche actual={grupo[0]!.imagenUrl} archivo={archivo} quitar={quitar} onElegir={setArchivo} onQuitar={setQuitar} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={guardar.isPending}>
          Guardar cambios
        </Boton>
      </div>
    </form>
  );
}
