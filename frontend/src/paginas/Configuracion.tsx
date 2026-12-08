import type { ReactNode } from 'react';
import { useAuth } from '../auth/ContextoAuth';
import { Encabezado } from '../layout/Encabezado';
import { ETIQUETA_ROL } from '../utilidades/formato';
import { InstalarApp } from '../componentes/InstalarApp';
import { AvisosPush } from '../notificaciones/AvisosPush';
import { FormularioCambioPassword } from './FormularioCambioPassword';

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-linea-2 py-2.5 text-[13px] last:border-b-0">
      <dt className="text-apagado">{etiqueta}</dt>
      <dd className="m-0 truncate text-right font-semibold">{children}</dd>
    </div>
  );
}

export function Configuracion() {
  const { perfil } = useAuth();
  if (!perfil) return null;
  return (
    <>
      <Encabezado titulo="Configuración" subtitulo="Tus datos y tu contraseña." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="titulo-cuenta" className="rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 id="titulo-cuenta" className="m-0 mb-2 text-[15px] font-semibold">
            Mi cuenta
          </h2>
          <dl className="m-0">
            <Dato etiqueta="Nombre">{perfil.nombre}</Dato>
            <Dato etiqueta="Email">{perfil.email}</Dato>
            <Dato etiqueta="Rol">{ETIQUETA_ROL[perfil.rol]}</Dato>
            <Dato etiqueta="Distribuidora">{perfil.distribuidora.nombre}</Dato>
            {perfil.comercio && <Dato etiqueta="Comercio">{perfil.comercio.nombre}</Dato>}
          </dl>
        </section>
        <section aria-labelledby="titulo-password" className="rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
          <h2 id="titulo-password" className="m-0 mb-4 text-[15px] font-semibold">
            Cambiar contraseña
          </h2>
          <FormularioCambioPassword />
        </section>
      </div>
      <AvisosPush />
      <InstalarApp />
    </>
  );
}
