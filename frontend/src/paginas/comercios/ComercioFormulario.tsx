import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { CONDICIONES_IVA, crearComercio, editarComercio, ETIQUETA_CONDICION_IVA, type ComercioDetalle, type CondicionIva, type DatosComercio } from '../../api/comercios';
import { ErrorApi } from '../../api/cliente';
import { listarZonas } from '../../api/zonas';
import { listarPreventistas } from '../../api/comercios';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { esCuitValido, formatearCuit } from '../../utilidades/cuit';
import { describirDias } from '../../utilidades/dias';
import { parsearImporte } from '../../utilidades/formato';

type Modo = 'contado' | 'tope' | 'sin';
type Campos = 'nombre' | 'cuit' | 'email' | 'telefono' | 'limite' | 'razonSocial' | 'direccion' | 'contacto' | 'zonaId' | 'preventistaId' | 'general';
type Errores = Partial<Record<Campos, string>>;

const modoDe = (limite: string | null | undefined): Modo => (limite === null ? 'sin' : Number(limite ?? 0) === 0 ? 'contado' : 'tope');

interface Props {
  /** Si se indica, se edita; si no, se crea uno nuevo. */
  comercio?: ComercioDetalle | undefined;
  onCerrar: () => void;
  onGuardado: (comercio: ComercioDetalle) => void;
}

export function ComercioFormulario({ comercio, onCerrar, onGuardado }: Props) {
  const editando = Boolean(comercio);
  const cliente = useQueryClient();
  const zonas = useQuery({ queryKey: ['zonas'], queryFn: listarZonas });
  const preventistas = useQuery({ queryKey: ['preventistas'], queryFn: listarPreventistas });

  const [nombre, setNombre] = useState(comercio?.nombre ?? '');
  const [razonSocial, setRazonSocial] = useState(comercio?.razonSocial ?? '');
  const [condicionIva, setCondicionIva] = useState<CondicionIva>(comercio?.condicionIva ?? 'monotributo');
  const [cuit, setCuit] = useState(comercio?.cuit ?? '');
  const [direccion, setDireccion] = useState(comercio?.direccion ?? '');
  const [telefono, setTelefono] = useState(comercio?.telefono ?? '');
  const [email, setEmail] = useState(comercio?.email ?? '');
  const [contacto, setContacto] = useState(comercio?.contacto ?? '');
  const [zonaId, setZonaId] = useState(comercio?.zona ? String(comercio.zona.id) : '');
  const [preventistaId, setPreventistaId] = useState(comercio?.preventista ? String(comercio.preventista.id) : '');
  const [modo, setModo] = useState<Modo>(modoDe(comercio?.cuenta?.limiteCredito ?? '0'));
  const [tope, setTope] = useState(comercio?.cuenta?.limiteCredito && Number(comercio.cuenta.limiteCredito) > 0 ? String(Number(comercio.cuenta.limiteCredito)) : '');
  const [errores, setErrores] = useState<Errores>({});
  const limpiar = (campo: Campos): void => setErrores((e) => (e[campo] ? { ...e, [campo]: undefined } : e));

  const guardar = useMutation({
    mutationFn: (datos: DatosComercio): Promise<ComercioDetalle> => (comercio ? editarComercio(comercio.id, datos) : crearComercio(datos)),
    onSuccess: async (guardado) => {
      await Promise.all(['comercios', 'comercio', 'zonas'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      onGuardado(guardado);
    },
    onError: (error) => {
      if (error instanceof ErrorApi) {
        if (error.codigo === 'CUIT_EN_USO') return setErrores({ cuit: 'Ya hay un comercio con ese CUIT' });
        if (error.codigo === 'DATOS_INVALIDOS' && error.detalles?.length) {
          const porCampo: Errores = {};
          for (const d of error.detalles) porCampo[(d.campo === 'limiteCredito' ? 'limite' : ['nombre', 'cuit', 'email', 'telefono', 'zonaId', 'preventistaId', 'razonSocial', 'direccion', 'contacto'].includes(d.campo) ? d.campo : 'general') as Campos] = d.mensaje;
          return setErrores(porCampo);
        }
        return setErrores({ general: error.message });
      }
      setErrores({ general: 'No se pudo guardar el comercio. Intentá de nuevo.' });
    },
  });

  function enviar(evento: FormEvent): void {
    evento.preventDefault();
    const nuevos: Errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre del comercio';
    const cuitTexto = cuit.trim();
    if (cuitTexto && !esCuitValido(cuitTexto)) nuevos.cuit = 'El CUIT no es válido (revisá los 11 dígitos)';
    else if (!cuitTexto && condicionIva !== 'consumidor_final') nuevos.cuit = 'El CUIT es obligatorio para esta condición frente al IVA';
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) nuevos.email = 'El email no es válido';
    if (telefono.trim() && !/^[0-9+()\-\s]+$/.test(telefono.trim())) nuevos.telefono = 'Solo números, espacios, + y -';
    let limiteCredito: string | null = '0';
    if (modo === 'sin') limiteCredito = null;
    else if (modo === 'tope') {
      const monto = parsearImporte(tope);
      if (!monto || Number(monto) <= 0) nuevos.limite = 'Escribí un monto mayor a cero';
      limiteCredito = monto;
    }
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) return;

    guardar.mutate({
      nombre: nombre.trim(),
      razonSocial: razonSocial.trim() || null,
      cuit: cuitTexto ? formatearCuit(cuitTexto) : null,
      condicionIva,
      direccion: direccion.trim() || null,
      telefono: telefono.trim() || null,
      email: email.trim() || null,
      contacto: contacto.trim() || null,
      zonaId: zonaId ? Number(zonaId) : null,
      preventistaId: preventistaId ? Number(preventistaId) : null,
      limiteCredito,
    });
  }

  return (
    <Modal titulo={editando ? 'Editar comercio' : 'Nuevo comercio'} etiqueta="Comercios" onCerrar={onCerrar} ancho={680}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre del comercio" value={nombre} onChange={(e) => { setNombre(e.target.value); limpiar('nombre'); }} error={errores.nombre} maxLength={100} autoComplete="off" />
          <Campo etiqueta="Razón social" value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} error={errores.razonSocial} maxLength={150} autoComplete="off" ayuda="Opcional" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Selector etiqueta="Condición frente al IVA" value={condicionIva} onChange={(e) => { setCondicionIva(e.target.value as CondicionIva); limpiar('cuit'); }}>
            {CONDICIONES_IVA.map((c) => (
              <option key={c} value={c}>
                {ETIQUETA_CONDICION_IVA[c]}
              </option>
            ))}
          </Selector>
          <Campo
            etiqueta="CUIT"
            inputMode="numeric"
            placeholder="20-12345678-6"
            value={cuit}
            onChange={(e) => { setCuit(e.target.value); limpiar('cuit'); }}
            onBlur={() => esCuitValido(cuit) && setCuit(formatearCuit(cuit))}
            error={errores.cuit}
            ayuda={condicionIva === 'consumidor_final' ? 'Opcional para consumidores finales' : 'Se usa para emitir la factura'}
            autoComplete="off"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Dirección" value={direccion} onChange={(e) => setDireccion(e.target.value)} error={errores.direccion} maxLength={200} autoComplete="off" />
          <Selector etiqueta="Zona de reparto" value={zonaId} onChange={(e) => setZonaId(e.target.value)} error={errores.zonaId} ayuda={zonaId ? describirDias(zonas.data?.find((z) => String(z.id) === zonaId)?.diasEntrega ?? []) : 'Define qué días se le entrega'}>
            <option value="">Sin zona</option>
            {zonas.data?.map((z) => (
              <option key={z.id} value={z.id}>
                {z.nombre}
              </option>
            ))}
          </Selector>
        </div>

        <Selector etiqueta="Preventista" value={preventistaId} onChange={(e) => setPreventistaId(e.target.value)} error={errores.preventistaId} ayuda="Quién lo visita y le toma el pedido. Sus pedidos le cuentan a ese preventista.">
          <option value="">Sin preventista</option>
          {preventistas.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre} ({p.comercios} {p.comercios === 1 ? 'comercio' : 'comercios'})
            </option>
          ))}
        </Selector>

        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Contacto" value={contacto} onChange={(e) => setContacto(e.target.value)} error={errores.contacto} maxLength={100} autoComplete="off" />
          <Campo etiqueta="Teléfono" inputMode="tel" value={telefono} onChange={(e) => { setTelefono(e.target.value); limpiar('telefono'); }} error={errores.telefono} maxLength={30} autoComplete="off" />
          <Campo etiqueta="Email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); limpiar('email'); }} error={errores.email} autoComplete="off" />
        </div>

        <fieldset className="m-0 flex flex-col gap-2.5 rounded-chico border border-linea p-3.5">
          <legend className="px-1 text-[12.5px] font-semibold text-tinta-2">Crédito</legend>
          {([
            ['contado', 'Solo contado', 'No puede deber nada: se le entrega contra pago.'],
            ['tope', 'Con límite de crédito', 'Puede acumular deuda hasta un monto máximo.'],
            ['sin', 'Sin tope', 'Sin límite de deuda (usalo con cuidado).'],
          ] as const).map(([valor, titulo, ayuda]) => (
            <label key={valor} className="flex items-start gap-2.5 text-[13px]">
              <input type="radio" name="modo-credito" checked={modo === valor} onChange={() => { setModo(valor); limpiar('limite'); }} className="mt-0.5 size-4 accent-acento" />
              <span>
                <strong>{titulo}.</strong> <span className="text-apagado">{ayuda}</span>
              </span>
            </label>
          ))}
          {modo === 'tope' && <Campo etiqueta="Límite de crédito" inputMode="decimal" placeholder="1.500.000" value={tope} onChange={(e) => { setTope(e.target.value); limpiar('limite'); }} error={errores.limite} className="max-w-[240px]" autoFocus />}
        </fieldset>

        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardar.isPending}>
            {editando ? 'Guardar cambios' : 'Crear comercio'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
