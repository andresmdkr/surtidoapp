import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { editarPromocion, quitarImagenDePromocion, subirImagenDePromocion, type Promocion } from '../../api/promociones';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { CampoDeAfiche } from '../../componentes/CampoDeAfiche';
import { descuentoDe } from '../../componentes/Oferta';
import { hoyArgentina } from '../../utilidades/dias';
import { describirPresentacion, formatearMoneda, parsearImporte } from '../../utilidades/formato';
import { comoTexto } from '../../utilidades/ofertas';
import { CamposDeVigencia } from './CamposDeVigencia';

type Errores = Partial<Record<'precio' | 'descuento' | 'desde' | 'hasta' | 'general', string>>;

interface Props {
  promocion: Promocion;
  onCerrar: () => void;
  onGuardado: (promociones: Promocion[]) => void | Promise<void>;
}

/** Editar una oferta de un solo producto: precio (o porcentaje), fechas y afiche. El producto no se cambia. */
export function PromocionUnoForm({ promocion, onCerrar, onGuardado }: Props) {
  const hoy = hoyArgentina();
  const [precio, setPrecio] = useState(String(Number(promocion.precioPromocional)).replace('.', ','));
  const [descuento, setDescuento] = useState(String(promocion.descuento));
  const [desde, setDesde] = useState(promocion.desde);
  const [hasta, setHasta] = useState(promocion.hasta);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitar, setQuitar] = useState(false);
  const [errores, setErrores] = useState<Errores>({});

  const precioNormal = promocion.precioNormal;
  const precioFinal = parsearImporte(precio);
  const ahorro = precioFinal && Number(precioFinal) < Number(precioNormal) ? Number(precioNormal) - Number(precioFinal) : null;
  const limpiar = (campo: keyof Errores): void => setErrores((e) => ({ ...e, [campo]: undefined, general: undefined }));
  // Los dos campos se mantienen en sintonía: lo que se escribe en uno recalcula el otro.
  const alCambiarPrecio = (texto: string): void => {
    setPrecio(texto);
    limpiar('precio');
    const valor = parsearImporte(texto);
    setDescuento(valor ? String(Math.max(0, descuentoDe(precioNormal, valor))) : '');
  };
  const alCambiarDescuento = (texto: string): void => {
    setDescuento(texto);
    limpiar('descuento');
    const pct = Number(texto.replace(',', '.'));
    if (texto.trim() !== '' && Number.isFinite(pct) && pct > 0 && pct < 100) setPrecio(comoTexto(Number(precioNormal) * (1 - pct / 100)));
  };

  const guardar = useMutation({
    mutationFn: async () => {
      let ultima = await editarPromocion(promocion.id, { precioPromocional: precioFinal!, desde, hasta });
      if (archivo) ultima = (await subirImagenDePromocion({ id: promocion.id }, archivo))[0]!;
      else if (quitar && promocion.imagenUrl) ultima = (await quitarImagenDePromocion({ id: promocion.id }))[0]!;
      return ultima;
    },
    onSuccess: (p) => onGuardado([p]),
    onError: (e) => {
      if (e instanceof ErrorApi) {
        const porCampo: Errores = {};
        for (const d of e.detalles ?? []) {
          if (d.campo === 'precioPromocional') porCampo.precio = d.mensaje;
          else if (d.campo === 'desde' || d.campo === 'hasta') porCampo[d.campo] = d.mensaje;
        }
        setErrores({ ...porCampo, general: e.message });
      } else setErrores({ general: 'No se pudo guardar la oferta. Intentá de nuevo.' });
    },
  });

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    const nuevos: Errores = {};
    if (!precioFinal || Number(precioFinal) <= 0) nuevos.precio = 'Escribí el precio de oferta';
    else if (Number(precioFinal) >= Number(precioNormal)) nuevos.precio = `Tiene que ser menor al precio normal (${formatearMoneda(precioNormal)})`;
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
      <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[13px] text-tinta-2">
        <strong>{promocion.producto.nombre}</strong> · {describirPresentacion(promocion.producto.unidadVenta, promocion.producto.unidadesPorBulto)} · precio normal {formatearMoneda(precioNormal)}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Precio de oferta" inputMode="decimal" placeholder="Ej.: 21900" value={precio} onChange={(e) => alCambiarPrecio(e.target.value)} error={errores.precio} ayuda="IVA incluido, como el precio normal." />
        <Campo etiqueta="o descuento (%)" inputMode="decimal" placeholder="Ej.: 12" value={descuento} onChange={(e) => alCambiarDescuento(e.target.value)} error={errores.descuento} />
      </div>
      {ahorro !== null && (
        <p role="status" className="m-0 rounded-chico bg-exito-fondo px-3 py-2 text-[13px] text-exito">
          Normal <s>{formatearMoneda(precioNormal)}</s> → oferta <strong>{formatearMoneda(precioFinal!)}</strong> · −{descuentoDe(precioNormal, precioFinal!)}% (ahorran {formatearMoneda(ahorro)} por unidad de venta)
        </p>
      )}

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

      <CampoDeAfiche actual={promocion.imagenUrl} archivo={archivo} quitar={quitar} onElegir={setArchivo} onQuitar={setQuitar} />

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
