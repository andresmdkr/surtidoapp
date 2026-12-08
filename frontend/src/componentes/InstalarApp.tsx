import { esIos, estaInstalada, useInstalacion } from '../pwa/instalacion';
import { Boton } from './Boton';

/** Tarjeta de Configuración para instalar la aplicación en el celular o la PC. */
export function InstalarApp() {
  const { puedeInstalar, instalar } = useInstalacion();
  const instalada = estaInstalada();

  return (
    <section aria-labelledby="titulo-instalar" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <h2 id="titulo-instalar" className="m-0 text-[15px] font-semibold">Instalar la aplicación</h2>
      {instalada ? (
        <p className="m-0 text-[13px] text-tinta-3">Ya estás usando la aplicación instalada.</p>
      ) : puedeInstalar ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-[13px] text-tinta-3">Tené SurtidoAPP como una app más: ícono propio, pantalla completa y acceso directo.</p>
          <Boton onClick={() => void instalar()}>Instalar</Boton>
        </div>
      ) : esIos() ? (
        <p className="m-0 text-[13px] text-tinta-3">En el iPhone o iPad: tocá el botón de compartir de Safari y elegí <strong>"Agregar a pantalla de inicio"</strong>.</p>
      ) : (
        <p className="m-0 text-[13px] text-tinta-3">Desde el menú de tu navegador elegí <strong>"Instalar aplicación"</strong> (o "Agregar a la pantalla de inicio" en el celular). Si no aparece, probá con Chrome o Edge.</p>
      )}
    </section>
  );
}
