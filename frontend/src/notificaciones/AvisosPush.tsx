import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ErrorApi } from '../api/cliente';
import { useAuth } from '../auth/ContextoAuth';
import { configuracionPush, guardarSuscripcionPush, probarPush, quitarSuscripcionPush, type ResultadoPruebaPush, type SuscripcionPushJson } from '../api/notificaciones';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { MUESTRAS_PARA_EL_COMERCIO, MUESTRAS_PARA_LA_DISTRIBUIDORA, type MuestraDeAviso } from './muestras';
import { pushSoportado as soportado, recordarPushDesactivado, suscripcionConLaClaveActual } from './useSincronizarPush';

async function suscripcionActual(): Promise<PushSubscription | null> {
  const registro = await navigator.serviceWorker.ready;
  return registro.pushManager.getSubscription();
}

/** Un botón por tipo de aviso: manda un ejemplo a este dispositivo para ver cómo se ve (ícono, título, vibración y botón). */
function MenuDeMuestras({ enviando, onProbar }: { enviando: boolean; onProbar: (estilo: string) => void }) {
  const grupo = (titulo: string, muestras: MuestraDeAviso[]) => (
    <div role="group" aria-label={titulo} className="flex flex-col gap-1.5">
      <span className="text-[12px] font-semibold text-tinta-2">{titulo}</span>
      <div className="flex flex-wrap gap-1.5">
        {muestras.map((m) => (
          <button
            key={m.estilo}
            type="button"
            disabled={enviando}
            onClick={() => onProbar(m.estilo)}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-borde-2 bg-superficie px-3 text-[12.5px] font-medium text-tinta-2 transition-colors hover:bg-suave-2 disabled:cursor-default disabled:opacity-50"
          >
            <span aria-hidden="true">{m.emoji}</span>
            {m.nombre}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <details className="rounded-chico bg-superficie lg:border lg:border-linea">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-[13.5px] font-semibold">
        <span>Ver cómo se ve cada aviso</span>
        <span className="text-[12.5px] font-normal text-acento">Mandar ejemplos</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-linea p-3">
        <p className="m-0 text-[12.5px] text-apagado">Cada botón manda a este dispositivo un ejemplo de ese aviso, con su ícono, su vibración y su botón. Para verlos como los vería un cliente, cerrá la app o mandá el ejemplo y salí.</p>
        {grupo('Para el comercio', MUESTRAS_PARA_EL_COMERCIO)}
        {grupo('Para la distribuidora', MUESTRAS_PARA_LA_DISTRIBUIDORA)}
      </div>
    </details>
  );
}

/** Qué decirle a la persona cuando el aviso de prueba no se pudo entregar. */
function textoDeFalla(r: ResultadoPruebaPush): string {
  if (r.vencidos > 0 && r.fallidos === 0) return 'Este dispositivo ya no recibe avisos (el navegador lo dio de baja). Desactivalos y volvé a activarlos.';
  const motivo = r.detalle ? ` Motivo: ${r.detalle}.` : '';
  const claves = /\b(401|403)\b/.test(r.detalle ?? '') ? ' Probablemente este dispositivo se activó con otras claves del servidor: tocá «Desactivar en este dispositivo» y volvé a activarlo.' : ' Intentá de nuevo en un rato.';
  return `No se pudo entregar el aviso de prueba.${motivo}${claves}`;
}

/** Activa o desactiva los avisos push en este dispositivo (celular o PC). */
export function AvisosPush() {
  const { perfil } = useAuth(); // los ejemplos de cada aviso son solo para el administrador
  const configuracion = useQuery({ queryKey: ['notificaciones', 'push'], queryFn: configuracionPush, staleTime: 300_000 });
  const [activo, setActivo] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prueba, setPrueba] = useState<{ tipo: 'exito' | 'aviso'; texto: string } | null>(null);
  const permiso = soportado() ? Notification.permission : 'denied';

  useEffect(() => {
    if (!soportado()) return;
    void suscripcionActual().then((s) => setActivo(s !== null), () => setActivo(false));
  }, []);

  const activar = useMutation({
    mutationFn: async () => {
      const clave = configuracion.data?.clavePublica;
      if (!clave) throw new Error('El servidor no tiene activadas las notificaciones push.');
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('No diste permiso para mostrar notificaciones. Podés cambiarlo en la configuración del navegador.');
      const registro = await navigator.serviceWorker.ready;
      const suscripcion = await suscripcionConLaClaveActual(registro, clave);
      await guardarSuscripcionPush(suscripcion.toJSON() as SuscripcionPushJson);
    },
    onSuccess: () => {
      recordarPushDesactivado(false);
      setError(null);
      setActivo(true);
    },
    onError: (e) => setError(e instanceof ErrorApi || e instanceof Error ? e.message : 'No se pudieron activar los avisos.'),
  });
  const probar = useMutation({
    mutationFn: (estilo?: string) => probarPush(estilo),
    onSuccess: (r: ResultadoPruebaPush) => {
      setError(null);
      setPrueba(
        r.enviados > 0
          ? { tipo: 'exito', texto: 'Mandamos el aviso de prueba. Tendría que aparecer en unos segundos como notificación del celular. Si no aparece con la app cerrada, revisá que las notificaciones de este navegador estén permitidas y que el ahorro de batería no lo esté frenando.' }
          : { tipo: 'aviso', texto: textoDeFalla(r) },
      );
    },
    onError: (e) => {
      setPrueba(null);
      setError(e instanceof ErrorApi ? e.message : 'No se pudo mandar el aviso de prueba.');
    },
  });
  const desactivar = useMutation({
    mutationFn: async () => {
      const suscripcion = await suscripcionActual();
      if (!suscripcion) return;
      await quitarSuscripcion(suscripcion);
    },
    onSuccess: () => {
      recordarPushDesactivado(true);
      setError(null);
      setActivo(false);
      setPrueba(null);
    },
    onError: () => setError('No se pudieron desactivar los avisos. Intentá de nuevo.'),
  });

  let contenido;
  if (!soportado()) contenido = <p className="m-0 text-[13px] text-apagado">Este navegador no permite notificaciones push. Probá instalando la aplicación o usando uno más reciente.</p>;
  else if (configuracion.data && !configuracion.data.disponible && configuracion.data.motivo) contenido = <Alerta tipo="error">Los avisos push no funcionan porque las claves del servidor están mal cargadas. {configuracion.data.motivo}</Alerta>;
  else if (configuracion.data && !configuracion.data.disponible) contenido = <p className="m-0 text-[13px] text-apagado">Las notificaciones push todavía no están activadas en el servidor.</p>;
  else if (permiso === 'denied' && !activo) contenido = <p className="m-0 text-[13px] text-apagado">Bloqueaste las notificaciones en este navegador. Para activarlas, habilitalas desde la configuración del sitio.</p>;
  else
    contenido = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13px] text-tinta-3">{activo ? 'Este dispositivo recibe avisos aunque no tengas la aplicación abierta.' : 'Recibí avisos de pedidos, pagos y stock en este dispositivo aunque no tengas la aplicación abierta.'}</p>
        {activo ? (
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" cargando={probar.isPending} onClick={() => probar.mutate(undefined)}>Mandar un aviso de prueba</Boton>
            <Boton variante="secundario" cargando={desactivar.isPending} onClick={() => desactivar.mutate()}>Desactivar en este dispositivo</Boton>
          </div>
        ) : (
          <Boton cargando={activar.isPending} disabled={activo === null || !configuracion.data} onClick={() => activar.mutate()}>Activar en este dispositivo</Boton>
        )}
      </div>
    );

  return (
    <section aria-labelledby="titulo-push" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <h2 id="titulo-push" className="m-0 text-[15px] font-semibold">Avisos en este dispositivo</h2>
      {error && <Alerta tipo="error">{error}</Alerta>}
      {prueba && <Alerta tipo={prueba.tipo}>{prueba.texto}</Alerta>}
      {contenido}
      {activo && perfil?.rol === 'admin' && <MenuDeMuestras enviando={probar.isPending} onProbar={(estilo) => probar.mutate(estilo)} />}
    </section>
  );
}

async function quitarSuscripcion(suscripcion: PushSubscription): Promise<void> {
  const endpoint = suscripcion.endpoint;
  await quitarSuscripcionPush(endpoint);
  await suscripcion.unsubscribe();
}
