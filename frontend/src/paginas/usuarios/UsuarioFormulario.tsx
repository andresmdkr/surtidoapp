import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { Rol } from '../../api/auth';
import { ErrorApi } from '../../api/cliente';
import { listarComercios } from '../../api/comercios';
import { crearUsuario, DESCRIPCION_ROL, ETIQUETA_ROL_USUARIO, type Usuario } from '../../api/usuarios';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { useDebounce } from '../../utilidades/useDebounce';

const ROLES: Rol[] = ['admin', 'administrativo', 'vendedor', 'preventista', 'deposito', 'repartidor', 'comercio'];

interface Props {
  /** Si se indica, el usuario se crea para ese comercio (rol "comercio") y no se pregunta nada más. */
  comercioFijo?: { id: number; nombre: string } | undefined;
  onCerrar: () => void;
  /** Se llama con el usuario creado y su contraseña temporal (se muestra una sola vez). */
  onCreado: (usuario: Usuario, passwordTemporal: string | undefined) => void;
}

function BuscadorDeComercio({ onElegir, error }: { onElegir: (c: { id: number; nombre: string }) => void; error?: string | undefined }) {
  const [texto, setTexto] = useState('');
  const buscar = useDebounce(texto.trim(), 250);
  const resultados = useQuery({ queryKey: ['comercios', 'selector', buscar], queryFn: () => listarComercios({ buscar, limite: 8 }), enabled: buscar.length >= 2 });
  return (
    <div className="flex flex-col gap-2">
      <Campo etiqueta="Comercio" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscá por nombre, CUIT o dirección" autoComplete="off" error={error} role="combobox" aria-expanded={buscar.length >= 2} aria-controls="resultados-comercio" />
      {buscar.length >= 2 && (
        <ul id="resultados-comercio" role="listbox" aria-label="Comercios encontrados" className="m-0 flex max-h-48 list-none flex-col overflow-y-auto rounded-chico border border-borde p-0">
          {resultados.isLoading && <li className="px-3 py-2.5 text-[13px] text-apagado">Buscando…</li>}
          {resultados.data?.datos.length === 0 && <li className="px-3 py-2.5 text-[13px] text-apagado">No hay comercios con ese nombre.</li>}
          {resultados.data?.datos.map((c) => (
            <li key={c.id} role="option" aria-selected="false">
              <button type="button" onClick={() => onElegir({ id: c.id, nombre: c.nombre })} className="flex w-full flex-col border-b border-linea-2 px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-suave-2">
                <span className="font-medium">{c.nombre}</span>
                <span className="text-[11.5px] text-apagado">{[c.cuit, c.direccion].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Alta de un usuario: el sistema genera una contraseña temporal que hay que pasarle a la persona. */
export function UsuarioFormulario({ comercioFijo, onCerrar, onCreado }: Props) {
  const cliente = useQueryClient();
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol>(comercioFijo ? 'comercio' : 'vendedor');
  const [comercio, setComercio] = useState<{ id: number; nombre: string } | null>(comercioFijo ?? null);
  const [comision, setComision] = useState('');
  const [errores, setErrores] = useState<Partial<Record<'nombre' | 'email' | 'comercio' | 'comision' | 'general', string>>>({});
  const comisionNumero = comision.trim() === '' ? null : Number(comision.trim().replace(',', '.'));

  const crear = useMutation({
    mutationFn: () => crearUsuario({ nombre: nombre.trim(), email: email.trim(), rol, comercioId: rol === 'comercio' ? comercio?.id : null, comisionPorcentaje: rol === 'preventista' ? comisionNumero : null }),
    onSuccess: async ({ usuario, passwordTemporal }) => {
      await Promise.all(['usuarios', 'comercio', 'comercios'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
      onCreado(usuario, passwordTemporal);
    },
    onError: (error) => {
      if (error instanceof ErrorApi && error.codigo === 'EMAIL_EN_USO') return setErrores({ email: 'Ya existe un usuario con ese email' });
      setErrores({ general: error instanceof ErrorApi ? error.message : 'No se pudo crear el usuario. Intentá de nuevo.' });
    },
  });

  function enviar(e: FormEvent): void {
    e.preventDefault();
    const nuevos: typeof errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre de la persona';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) nuevos.email = 'Escribí un email válido';
    if (rol === 'comercio' && !comercio) nuevos.comercio = 'Elegí el comercio al que pertenece';
    if (rol === 'preventista' && comisionNumero !== null && !(comisionNumero >= 0 && comisionNumero <= 100)) nuevos.comision = 'Escribí un porcentaje entre 0 y 100';
    setErrores(nuevos);
    if (Object.keys(nuevos).length === 0) crear.mutate();
  }

  return (
    <Modal titulo="Nuevo usuario" etiqueta={comercioFijo?.nombre ?? 'Usuarios'} onCerrar={onCerrar} ancho={500}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        <Campo etiqueta="Nombre y apellido" value={nombre} onChange={(e) => { setNombre(e.target.value); setErrores((x) => ({ ...x, nombre: undefined })); }} error={errores.nombre} maxLength={100} autoComplete="off" />
        <Campo etiqueta="Email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErrores((x) => ({ ...x, email: undefined })); }} error={errores.email} ayuda="Con este email va a ingresar al sistema." autoComplete="off" />

        {!comercioFijo && (
          <Selector etiqueta="Rol" ayuda={DESCRIPCION_ROL[rol]} value={rol} onChange={(e) => { setRol(e.target.value as Rol); setErrores((x) => ({ ...x, comercio: undefined })); }}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ETIQUETA_ROL_USUARIO[r]}
              </option>
            ))}
          </Selector>
        )}

        {rol === 'comercio' && !comercioFijo && (
          comercio ? (
            <div className="flex items-center justify-between gap-3 rounded-chico bg-suave-2 px-3 py-2.5 text-[13px]">
              <span>
                Comercio: <strong>{comercio.nombre}</strong>
              </span>
              <Boton variante="fantasma" className="h-8 px-3" onClick={() => setComercio(null)}>
                Cambiar
              </Boton>
            </div>
          ) : (
            <BuscadorDeComercio onElegir={setComercio} error={errores.comercio} />
          )
        )}

        {rol === 'preventista' && (
          <Campo etiqueta="Comisión (%)" inputMode="decimal" placeholder="3" value={comision} onChange={(e) => { setComision(e.target.value); setErrores((x) => ({ ...x, comision: undefined })); }} error={errores.comision} ayuda="Opcional. Sobre lo que se le entrega a su cartera; se puede cambiar después." className="max-w-[200px]" />
        )}

        <p className="m-0 rounded-chico bg-acento-fondo px-3 py-2 text-[12.5px] text-acento-tinta">El sistema genera una contraseña temporal. La persona tendrá que cambiarla en su primer ingreso.</p>

        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={crear.isPending}>
            Crear usuario
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
