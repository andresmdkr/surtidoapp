import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../../api/cliente';
import { crearDistribuidora, listarPlanes, type DatosNuevaDistribuidora } from '../../api/plataforma';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { esCuitValido, formatearCuit } from '../../utilidades/cuit';
import { formatearMoneda, parsearImporte } from '../../utilidades/formato';

type Campos = 'nombre' | 'cuit' | 'puntoVenta' | 'adminNombre' | 'adminEmail' | 'precio' | 'general';
type Errores = Partial<Record<Campos, string>>;

const CAMPO_DE_LA_API: Record<string, Campos> = { nombre: 'nombre', cuit: 'cuit', puntoVenta: 'puntoVenta', 'admin.nombre': 'adminNombre', 'admin.email': 'adminEmail', precioMensual: 'precio' };

interface Props {
  onCerrar: () => void;
  /** Se llama con el acceso del administrador, que se muestra una sola vez. */
  onCreada: (distribuidoraId: number, nombre: string, admin: { email: string; passwordTemporal: string; nombre: string }) => void;
}

/** Alta de una distribuidora cliente: sus datos, el administrador que va a entrar primero y el plan que contrata. */
export function DistribuidoraFormulario({ onCerrar, onCreada }: Props) {
  const cliente = useQueryClient();
  const planes = useQuery({ queryKey: ['plataforma-planes'], queryFn: listarPlanes });
  const [nombre, setNombre] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [cuit, setCuit] = useState('');
  const [condicionIva, setCondicionIva] = useState<'' | 'responsable_inscripto' | 'monotributo' | 'exento'>('responsable_inscripto');
  const [domicilio, setDomicilio] = useState('');
  const [puntoVenta, setPuntoVenta] = useState('');
  const [adminNombre, setAdminNombre] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [planId, setPlanId] = useState('');
  const [precio, setPrecio] = useState('');
  const [dia, setDia] = useState('10');
  const [errores, setErrores] = useState<Errores>({});
  const limpiar = (campo: Campos): void => setErrores((e) => (e[campo] ? { ...e, [campo]: undefined } : e));

  const planElegido = planes.data?.find((p) => String(p.id) === planId);

  const crear = useMutation({
    mutationFn: (datos: DatosNuevaDistribuidora) => crearDistribuidora(datos),
    onSuccess: async (res) => {
      await Promise.all(['plataforma-distribuidoras', 'plataforma-resumen', 'plataforma-cobros', 'plataforma-planes'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
      onCreada(res.distribuidora.id, res.distribuidora.nombre, { ...res.admin, nombre: adminNombre.trim() });
    },
    onError: (error) => {
      if (error instanceof ErrorApi) {
        if (error.detalles?.length) {
          const porCampo: Errores = {};
          for (const d of error.detalles) porCampo[CAMPO_DE_LA_API[d.campo] ?? 'general'] = d.mensaje;
          return setErrores(porCampo);
        }
        // Errores del alta (email repetido, CUIT inválido…): se muestran donde corresponden.
        if (/email/i.test(error.message)) return setErrores({ adminEmail: error.message });
        if (/CUIT/i.test(error.message)) return setErrores({ cuit: error.message });
        return setErrores({ general: error.message });
      }
      setErrores({ general: 'No se pudo crear la distribuidora. Intentá de nuevo.' });
    },
  });

  function enviar(evento: FormEvent): void {
    evento.preventDefault();
    const nuevos: Errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre de la distribuidora';
    if (cuit.trim() && !esCuitValido(cuit)) nuevos.cuit = 'El CUIT no es válido (revisá los 11 dígitos)';
    if (puntoVenta.trim() && !/^\d{1,5}$/.test(puntoVenta.trim())) nuevos.puntoVenta = 'Un número de 1 a 99999';
    if (adminNombre.trim().length < 2) nuevos.adminNombre = 'Escribí el nombre del administrador';
    if (!/^\S+@\S+\.\S+$/.test(adminEmail.trim())) nuevos.adminEmail = 'El email no es válido';
    let precioMensual: string | null = null;
    if (precio.trim()) {
      precioMensual = parsearImporte(precio);
      if (!precioMensual) nuevos.precio = 'El importe no es válido';
    }
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) return;
    crear.mutate({
      nombre: nombre.trim(),
      razonSocial: razonSocial.trim() || null,
      cuit: cuit.trim() ? formatearCuit(cuit) : null,
      condicionIva: condicionIva || null,
      domicilio: domicilio.trim() || null,
      puntoVenta: puntoVenta.trim() ? Number(puntoVenta) : null,
      admin: { nombre: adminNombre.trim(), email: adminEmail.trim() },
      planId: planId ? Number(planId) : null,
      precioMensual,
      diaVencimiento: Number(dia),
    });
  }

  return (
    <Modal titulo="Nueva distribuidora" etiqueta="Plataforma" onCerrar={onCerrar} ancho={720}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

        <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
          <legend className="mb-3 p-0 text-[13px] font-semibold">Datos de la distribuidora</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Nombre comercial" value={nombre} onChange={(e) => { setNombre(e.target.value); limpiar('nombre'); }} error={errores.nombre} maxLength={100} autoComplete="off" />
            <Campo etiqueta="Razón social" value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} maxLength={150} ayuda="Opcional: la completa la distribuidora en Facturación" autoComplete="off" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="CUIT" inputMode="numeric" placeholder="30-12345678-0" value={cuit} onChange={(e) => { setCuit(e.target.value); limpiar('cuit'); }} onBlur={() => esCuitValido(cuit) && setCuit(formatearCuit(cuit))} error={errores.cuit} autoComplete="off" />
            <Selector etiqueta="Condición frente al IVA" value={condicionIva} onChange={(e) => setCondicionIva(e.target.value as typeof condicionIva)}>
              <option value="">Sin definir</option>
              <option value="responsable_inscripto">Responsable inscripto</option>
              <option value="monotributo">Monotributo</option>
              <option value="exento">Exento</option>
            </Selector>
            <Campo etiqueta="Punto de venta" inputMode="numeric" value={puntoVenta} onChange={(e) => { setPuntoVenta(e.target.value); limpiar('puntoVenta'); }} error={errores.puntoVenta} ayuda="El de ARCA, si ya lo tiene" autoComplete="off" />
          </div>
          <Campo etiqueta="Domicilio comercial" value={domicilio} onChange={(e) => setDomicilio(e.target.value)} maxLength={200} autoComplete="off" />
        </fieldset>

        <hr className="m-0 border-0 border-t border-linea" />
        <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
          <legend className="mb-3 p-0 text-[13px] font-semibold">Administrador de la distribuidora</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Nombre y apellido" value={adminNombre} onChange={(e) => { setAdminNombre(e.target.value); limpiar('adminNombre'); }} error={errores.adminNombre} maxLength={100} autoComplete="off" />
            <Campo etiqueta="Email" type="email" value={adminEmail} onChange={(e) => { setAdminEmail(e.target.value); limpiar('adminEmail'); }} error={errores.adminEmail} autoComplete="off" ayuda="Con este email va a ingresar" />
          </div>
          <p className="m-0 text-[12.5px] text-apagado">Al crear la distribuidora se genera una contraseña temporal para este administrador; la vas a ver una sola vez.</p>
        </fieldset>

        <hr className="m-0 border-0 border-t border-linea" />
        <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
          <legend className="mb-3 p-0 text-[13px] font-semibold">Suscripción al servicio</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Selector etiqueta="Plan" value={planId} onChange={(e) => { setPlanId(e.target.value); setPrecio(''); }}>
              <option value="">Sin plan (no se cobra)</option>
              {planes.data?.filter((p) => p.activo).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre} · {formatearMoneda(p.precioMensual)}
                </option>
              ))}
            </Selector>
            <Campo etiqueta="Precio mensual" inputMode="decimal" value={precio} onChange={(e) => { setPrecio(e.target.value); limpiar('precio'); }} error={errores.precio} placeholder={planElegido ? String(Number(planElegido.precioMensual)) : '0'} ayuda={planElegido ? 'Vacío = el precio del plan' : 'Vacío = no se cobra'} autoComplete="off" />
            <Selector etiqueta="Vence el día" value={dia} onChange={(e) => setDia(e.target.value)} ayuda="De cada mes">
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Selector>
          </div>
        </fieldset>

        <div className="flex justify-end gap-2 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={crear.isPending}>
            Crear distribuidora
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
