import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { guardarConfiguracion, type CondicionIvaEmisor, type ConfiguracionFacturacion } from '../../api/facturas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { esCuitValido } from '../../utilidades/cuit';

interface Props {
  configuracion: ConfiguracionFacturacion;
  onCerrar: () => void;
  onGuardado: () => void;
}

/** Datos de la distribuidora que ARCA exige en cada factura. */
export function ModalConfiguracionFacturacion({ configuracion: c, onCerrar, onGuardado }: Props) {
  const [razonSocial, setRazonSocial] = useState(c.razonSocial ?? '');
  const [cuit, setCuit] = useState(c.cuit ?? '');
  const [condicion, setCondicion] = useState<CondicionIvaEmisor | ''>(c.condicionIva ?? '');
  const [domicilio, setDomicilio] = useState(c.domicilio ?? '');
  const [puntoVenta, setPuntoVenta] = useState(c.puntoVenta ? String(c.puntoVenta) : '');
  const [ambiente, setAmbiente] = useState(c.ambienteArca);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const guardar = useMutation({
    mutationFn: () => guardarConfiguracion({ razonSocial: razonSocial.trim(), cuit: cuit.trim(), condicionIva: condicion as CondicionIvaEmisor, domicilio: domicilio.trim(), puntoVenta: Number(puntoVenta), ambienteArca: ambiente }),
    onSuccess: onGuardado,
    onError: (e) => {
      if (e instanceof ErrorApi && e.detalles?.length) setErrores(Object.fromEntries(e.detalles.map((d) => [d.campo, d.mensaje])));
      else setErrorGeneral(e instanceof ErrorApi ? e.message : 'No se pudieron guardar los datos. Intentá de nuevo.');
    },
  });

  const enviar = (evento: FormEvent): void => {
    evento.preventDefault();
    const nuevos: Record<string, string> = {};
    if (razonSocial.trim().length < 2) nuevos.razonSocial = 'Ingresá la razón social';
    if (!esCuitValido(cuit)) nuevos.cuit = 'El CUIT no es válido (revisá los 11 dígitos)';
    if (!condicion) nuevos.condicionIva = 'Elegí la condición frente al IVA';
    if (domicilio.trim().length < 2) nuevos.domicilio = 'Ingresá el domicilio';
    if (!/^\d{1,5}$/.test(puntoVenta) || Number(puntoVenta) < 1) nuevos.puntoVenta = 'El punto de venta es un número de 1 a 99999';
    setErrores(nuevos);
    setErrorGeneral(null);
    if (Object.keys(nuevos).length === 0) guardar.mutate();
  };

  return (
    <Modal titulo="Datos del emisor" etiqueta="Facturación" onCerrar={onCerrar} ancho={520}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errorGeneral && <Alerta tipo="error">{errorGeneral}</Alerta>}
        <p className="m-0 text-[12.5px] text-tinta-3">Son los datos que aparecen en cada factura. El CUIT tiene que coincidir con el del certificado digital de ARCA.</p>
        <Campo etiqueta="Razón social" value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} error={errores.razonSocial} maxLength={150} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="CUIT" inputMode="numeric" value={cuit} onChange={(e) => setCuit(e.target.value)} error={errores.cuit} placeholder="20-12345678-6" />
          <Selector etiqueta="Condición frente al IVA" value={condicion} onChange={(e) => setCondicion(e.target.value as CondicionIvaEmisor)} error={errores.condicionIva}>
            <option value="">Elegí una opción</option>
            <option value="responsable_inscripto">Responsable inscripto (factura A y B)</option>
            <option value="monotributo">Monotributo (factura C)</option>
          </Selector>
        </div>
        <Campo etiqueta="Domicilio comercial" value={domicilio} onChange={(e) => setDomicilio(e.target.value)} error={errores.domicilio} maxLength={200} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Punto de venta" inputMode="numeric" value={puntoVenta} onChange={(e) => setPuntoVenta(e.target.value)} error={errores.puntoVenta} ayuda="El que habilitaste en ARCA para facturar por web service." />
          <Selector etiqueta="Ambiente de ARCA" value={ambiente} onChange={(e) => setAmbiente(e.target.value as 'homologacion' | 'produccion')} ayuda={ambiente === 'produccion' ? 'Las facturas serán reales.' : 'Pruebas: sin validez fiscal.'}>
            <option value="homologacion">Homologación (pruebas)</option>
            <option value="produccion">Producción</option>
          </Selector>
        </div>
        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" cargando={guardar.isPending}>Guardar</Boton>
        </div>
      </form>
    </Modal>
  );
}
