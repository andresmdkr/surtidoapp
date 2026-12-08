import { useState } from 'react';
import { Alerta } from './Alerta';
import { Boton } from './Boton';
import { Icono } from './Icono';
import { Modal } from './Modal';

/**
 * Muestra una contraseña temporal recién generada. El servidor la entrega UNA sola vez: si se cierra
 * esta ventana sin copiarla, hay que generar otra.
 */
export function ContrasenaTemporal({ nombre, email, password, onCerrar }: { nombre: string; email: string; password: string; onCerrar: () => void }) {
  const [copiada, setCopiada] = useState(false);

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(password);
      setCopiada(true);
    } catch {
      setCopiada(false); // el navegador no dejó copiar: la persona puede seleccionarla a mano
    }
  }

  return (
    <Modal titulo="Contraseña temporal" etiqueta={nombre} onCerrar={onCerrar} ancho={460}>
      <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
        Pasale estos datos a <strong>{nombre}</strong>. Al ingresar por primera vez, el sistema le va a pedir que elija una contraseña propia.
      </p>
      <dl className="seleccionable m-0 flex flex-col gap-2 rounded-chico bg-suave-2 p-3.5 text-[13px]">
        <div className="flex justify-between gap-3">
          <dt className="text-apagado">Email</dt>
          <dd className="m-0 font-semibold break-all">{email}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-apagado">Contraseña</dt>
          <dd className="m-0 flex items-center gap-2">
            <code data-foco-inicial tabIndex={0} className="rounded-[6px] bg-superficie px-2.5 py-1 font-mono text-[15px] font-semibold tracking-wider select-all">
              {password}
            </code>
            <Boton variante="secundario" className="h-8 px-2.5" onClick={() => void copiar()} aria-label="Copiar contraseña">
              <Icono nombre={copiada ? 'check' : 'copiar'} tamano={14} />
              {copiada ? 'Copiada' : 'Copiar'}
            </Boton>
          </dd>
        </div>
      </dl>
      <Alerta tipo="aviso">Esta contraseña se muestra una sola vez. Si la perdés, generá una nueva desde la lista de usuarios.</Alerta>
      <div className="flex justify-end border-t border-linea pt-4">
        <Boton onClick={onCerrar}>Listo, ya la copié</Boton>
      </div>
    </Modal>
  );
}
