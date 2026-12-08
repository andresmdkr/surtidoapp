import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Rol } from '../../api/auth';
import { ETIQUETA_ROL_USUARIO, listarUsuarios, type FiltrosUsuarios, type Usuario } from '../../api/usuarios';
import { useAuth } from '../../auth/ContextoAuth';
import { Alerta } from '../../componentes/Alerta';
import { ContrasenaTemporal } from '../../componentes/ContrasenaTemporal';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Insignia } from '../../componentes/Insignia';
import { Modal } from '../../componentes/Modal';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { BuscadorYFiltros } from '../../componentes/movil/BuscadorYFiltros';
import { Avatar, FilaMovil, ListaMovil } from '../../componentes/movil/FilaMovil';
import { Paginacion } from '../../componentes/Paginacion';
import { Selector } from '../../componentes/Selector';
import { Encabezado } from '../../layout/Encabezado';
import { formatearFechaHora } from '../../utilidades/formato';
import { useDebounce } from '../../utilidades/useDebounce';
import { useEsMovil } from '../../utilidades/useEsMovil';
import { AccionesDeUsuario } from './AccionesDeUsuario';
import { ComisionDelPreventista } from './ComisionDelPreventista';
import { UsuarioFormulario } from './UsuarioFormulario';

const LIMITE = 20;
const TONO_ROL: Record<Rol, 'acento' | 'neutro'> = { admin: 'acento', administrativo: 'neutro', vendedor: 'neutro', preventista: 'neutro', deposito: 'neutro', repartidor: 'neutro', comercio: 'neutro', dueno: 'acento' };

/** Administración de usuarios: quién puede entrar al sistema, con qué rol, y altas con contraseña temporal. */
export function UsuariosPagina() {
  const { perfil } = useAuth();
  const esMovil = useEsMovil();
  const [buscar, setBuscar] = useState('');
  const [rol, setRol] = useState<Rol | ''>('');
  const [estado, setEstado] = useState<'' | 'true' | 'false'>('');
  const [pagina, setPagina] = useState(1);
  const [creando, setCreando] = useState(false);
  const [elegido, setElegido] = useState<number | null>(null);
  const [temporal, setTemporal] = useState<{ usuario: Usuario; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buscarDiferido = useDebounce(buscar.trim(), 300);
  const filtros: FiltrosUsuarios = { pagina, limite: LIMITE, buscar: buscarDiferido, rol, activo: estado === '' ? '' : estado === 'true' };
  const usuarios = useQuery({ queryKey: ['usuarios', filtros], queryFn: () => listarUsuarios(filtros), placeholderData: keepPreviousData });
  const cambiar = <T,>(fijar: (v: T) => void) => (valor: T): void => {
    fijar(valor);
    setPagina(1);
  };
  const total = usuarios.data?.total ?? 0;
  const hayFiltros = Boolean(buscarDiferido || rol || estado);
  // El usuario abierto se busca en la lista actual, así la hoja se actualiza sola al activarlo o desactivarlo.
  const abierto = usuarios.data?.datos.find((u) => u.id === elegido) ?? null;

  return (
    <>
      <Encabezado titulo="Usuarios" subtitulo={usuarios.data ? `${total} ${total === 1 ? 'usuario' : 'usuarios'}${hayFiltros ? ' con estos filtros' : ''}. Quien no está acá no puede ingresar al sistema.` : 'Cuentas de acceso al sistema.'} />

      {error && <Alerta tipo="error">{error}</Alerta>}

      <BuscadorYFiltros
        etiqueta="Buscar usuario"
        placeholder="Buscar por nombre o email"
        valor={buscar}
        onCambio={cambiar(setBuscar)}
        filtrosActivos={[rol, estado].filter(Boolean).length}
        onLimpiar={() => {
          setRol('');
          setEstado('');
          setPagina(1);
        }}
        filtros={
          <>
            <div className="w-[170px]">
              <Selector etiqueta="Rol" etiquetaOculta={!esMovil} value={rol} onChange={(e) => cambiar(setRol)(e.target.value as Rol | '')}>
                <option value="">Todos los roles</option>
                {(Object.keys(ETIQUETA_ROL_USUARIO) as Rol[]).filter((r) => r !== 'dueno').map((r) => (
                  <option key={r} value={r}>
                    {ETIQUETA_ROL_USUARIO[r]}
                  </option>
                ))}
              </Selector>
            </div>
            <div className="w-[150px]">
              <Selector etiqueta="Estado" etiquetaOculta={!esMovil} value={estado} onChange={(e) => cambiar(setEstado)(e.target.value as typeof estado)}>
                <option value="">Todos</option>
                <option value="true">Activos</option>
                <option value="false">Inactivos</option>
              </Selector>
            </div>
          </>
        }
        accion={<BotonFlotante texto="Nuevo usuario" onClick={() => setCreando(true)} />}
      />

      {usuarios.isError && <Alerta tipo="error">No se pudo cargar la lista de usuarios.</Alerta>}

      {esMovil ? (
        <>
          {usuarios.isLoading && <CargandoFilas />}
          {usuarios.data && usuarios.data.datos.length > 0 && (
            <ListaMovil etiqueta="Usuarios">
              {usuarios.data.datos.map((u) => (
                <FilaMovil
                  key={u.id}
                  onClick={() => setElegido(u.id)}
                  ariaLabel={`Opciones de ${u.nombre}`}
                  inicio={<Avatar nombre={u.nombre} tono={u.activo ? 'suave' : 'suave'} />}
                  titulo={`${u.nombre}${u.id === perfil?.id ? ' (vos)' : ''}`}
                  subtitulo={u.email}
                  etiquetas={
                    <>
                      <Insignia tono={TONO_ROL[u.rol]}>{ETIQUETA_ROL_USUARIO[u.rol]}</Insignia>
                      {!u.activo && <Insignia>Inactivo</Insignia>}
                      {u.debeCambiarPassword && <span className="text-[11.5px] text-aviso">Contraseña temporal</span>}
                    </>
                  }
                />
              ))}
            </ListaMovil>
          )}
        </>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Usuarios" className="min-w-[880px]">
            <div role="row" className="grid grid-cols-[minmax(0,1fr)_110px_minmax(0,170px)_100px_150px_minmax(0,300px)] items-center gap-3.5 border-b border-linea py-2 text-[11px] font-medium tracking-[0.05em] text-apagado uppercase">
              <span role="columnheader">Usuario</span>
              <span role="columnheader">Rol</span>
              <span role="columnheader">Comercio / comisión</span>
              <span role="columnheader">Estado</span>
              <span role="columnheader">Último ingreso</span>
              <span role="columnheader" className="sr-only">Acciones</span>
            </div>
            {usuarios.isLoading && <CargandoFilas />}
            {usuarios.data?.datos.map((u) => (
              <div role="row" key={u.id} className="grid min-h-[58px] grid-cols-[minmax(0,1fr)_110px_minmax(0,170px)_100px_150px_minmax(0,300px)] items-center gap-3.5 border-b border-linea-2 py-2">
                <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13.5px] font-semibold">{u.nombre}{u.id === perfil?.id ? ' (vos)' : ''}</span>
                  <span className="truncate text-[11.5px] text-apagado">{u.email}</span>
                </div>
                <div role="cell"><Insignia tono={TONO_ROL[u.rol]}>{ETIQUETA_ROL_USUARIO[u.rol]}</Insignia></div>
                {u.rol === 'preventista' ? (
                  <div role="cell"><ComisionDelPreventista usuario={u} onError={setError} /></div>
                ) : (
                  <span role="cell" className="truncate text-[13px] text-tinta-2">{u.comercioNombre ?? '—'}</span>
                )}
                <div role="cell" className="flex flex-col items-start gap-1">
                  {u.activo ? <Insignia tono="exito">Activo</Insignia> : <Insignia>Inactivo</Insignia>}
                  {u.debeCambiarPassword && <span className="text-[11px] text-aviso">Contraseña temporal</span>}
                </div>
                <span role="cell" className="text-[12.5px] text-tinta-3">{u.ultimoAccesoEn ? formatearFechaHora(u.ultimoAccesoEn) : 'Nunca ingresó'}</span>
                <div role="cell">
                  <AccionesDeUsuario usuario={u} esUnoMismo={u.id === perfil?.id} onError={setError} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {usuarios.data && usuarios.data.datos.length === 0 && <EstadoVacio icono="usuarios" titulo="No hay usuarios con esos filtros">Probá con otra búsqueda o sacá algún filtro.</EstadoVacio>}
      <Paginacion pagina={pagina} limite={LIMITE} total={total} onCambiar={setPagina} />

      {esMovil && abierto && (
        <Modal titulo={abierto.nombre} etiqueta={ETIQUETA_ROL_USUARIO[abierto.rol]} onCerrar={() => setElegido(null)}>
          <dl className="m-0 flex flex-col text-[14px]">
            {[
              ['Email', abierto.email],
              ...(abierto.rol === 'preventista' ? [] : [['Comercio', abierto.comercioNombre ?? '—']]),
              ['Estado', abierto.activo ? 'Activo' : 'Inactivo'],
              ['Último ingreso', abierto.ultimoAccesoEn ? formatearFechaHora(abierto.ultimoAccesoEn) : 'Nunca ingresó'],
            ].map(([etiqueta, valor]) => (
              <div key={etiqueta} className="flex justify-between gap-4 border-b border-linea-2 py-2.5 last:border-b-0">
                <dt className="text-apagado">{etiqueta}</dt>
                <dd className="m-0 text-right font-semibold break-all">{valor}</dd>
              </div>
            ))}
          </dl>
          {abierto.rol === 'preventista' && <ComisionDelPreventista usuario={abierto} onError={setError} />}
          {error && <Alerta tipo="error">{error}</Alerta>}
          <AccionesDeUsuario usuario={abierto} esUnoMismo={abierto.id === perfil?.id} onError={setError} />
        </Modal>
      )}

      {creando && (
        <UsuarioFormulario
          onCerrar={() => setCreando(false)}
          onCreado={(usuario, password) => {
            setCreando(false);
            if (password) setTemporal({ usuario, password });
          }}
        />
      )}
      {temporal && <ContrasenaTemporal nombre={temporal.usuario.nombre} email={temporal.usuario.email} password={temporal.password} onCerrar={() => setTemporal(null)} />}
    </>
  );
}
