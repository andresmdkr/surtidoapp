import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { obtenerCapacidadesDelAsistente, obtenerResumenDelDia, redactarMensajeParaComercio, type MensajeParaComercio, type PrioridadDelDia } from '../api/asistente';
import { ErrorApi } from '../api/cliente';
import { urlWhatsapp } from '../utilidades/contacto';
import { Alerta } from './Alerta';
import { Boton } from './Boton';
import { Icono } from './Icono';
import { Modal } from './Modal';

type Motivo = 'cobranza' | 'reactivacion';
type Tono = 'cordial' | 'firme';
const TITULO: Record<Motivo, string> = { cobranza: 'Recordatorio de pago', reactivacion: 'Invitar a volver a pedir' };

/** El mensaje de WhatsApp que redacta el asistente: se puede editar, cambiar de tono y abrir en WhatsApp (nada se envía solo). */
function ModalMensaje({ comercioId, nombre, motivo, onCerrar }: { comercioId: number; nombre: string; motivo: Motivo; onCerrar: () => void }) {
  const [tono, setTono] = useState<Tono>('cordial');
  const [texto, setTexto] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [datos, setDatos] = useState<MensajeParaComercio | null>(null);
  const redactar = useMutation({
    mutationFn: (t: Tono) => redactarMensajeParaComercio(comercioId, motivo, t),
    onSuccess: (m) => {
      setDatos(m);
      setTexto(m.mensaje);
      setCopiado(false);
    },
  });
  const { mutate } = redactar;
  // Se redacta una sola vez al abrir (cada redacción es una consulta al asistente).
  const pedido = useRef(false);
  useEffect(() => {
    if (pedido.current) return;
    pedido.current = true;
    mutate('cordial');
  }, [mutate]);

  const enlace = datos?.telefono ? urlWhatsapp(datos.telefono, texto) : null;
  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch {
      setCopiado(false); // el navegador no dejó copiar: la persona puede seleccionar el texto a mano
    }
  }
  const cambiarTono = (t: Tono): void => {
    setTono(t);
    redactar.mutate(t);
  };

  return (
    <Modal titulo={TITULO[motivo]} etiqueta={nombre} onCerrar={onCerrar} ancho={480}>
      <div role="group" aria-label="Tono del mensaje" className="flex gap-1.5">
        {(['cordial', 'firme'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tono === t} disabled={redactar.isPending} onClick={() => cambiarTono(t)} className={`h-9 rounded-full px-4 text-[13px] font-semibold ${tono === t ? 'bg-oscuro text-white' : 'bg-suave-2 text-tinta-2'}`}>
            {t === 'cordial' ? 'Cordial' : 'Firme'}
          </button>
        ))}
      </div>
      {redactar.isError && <Alerta tipo="error">{redactar.error instanceof ErrorApi ? redactar.error.message : 'No se pudo redactar el mensaje.'}</Alerta>}
      {redactar.isPending ? (
        <div role="status" aria-label="Redactando el mensaje" className="flex h-[120px] items-center justify-center gap-2 rounded-chico bg-suave-2 text-[13px] text-apagado">
          <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          Redactando…
        </div>
      ) : (
        datos && (
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
            Mensaje (podés editarlo)
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={7} maxLength={900} className="w-full resize-none rounded-chico border border-borde-2 bg-superficie p-3 text-[14px] font-normal leading-relaxed" />
          </label>
        )
      )}
      {datos && !datos.telefono && <Alerta tipo="aviso">Este comercio no tiene teléfono cargado: copiá el mensaje y mandáselo por otro medio.</Alerta>}
      {datos && !redactar.isPending && (
        <div className="flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" onClick={() => void copiar()} disabled={texto.trim().length < 5}>
            {copiado ? 'Copiado ✓' : 'Copiar mensaje'}
          </Boton>
          {enlace && (
            <a href={enlace} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center rounded-chico bg-exito px-4 text-[14px] font-semibold text-white lg:h-10 lg:text-[13px]">
              Abrir WhatsApp
            </a>
          )}
        </div>
      )}
      <p className="m-0 text-[11.5px] text-apagado">Redactado por el asistente con los datos de la cuenta. Revisalo antes de enviarlo: no se manda solo.</p>
    </Modal>
  );
}

const ICONO: Record<PrioridadDelDia['tipo'], { nombre: 'cobranzas' | 'comercios' | 'stock' | 'pedidos' | 'reportes'; clase: string }> = {
  cobro: { nombre: 'cobranzas', clase: 'bg-error-fondo text-error' },
  inactivo: { nombre: 'comercios', clase: 'bg-aviso-fondo text-aviso' },
  stock: { nombre: 'stock', clase: 'bg-aviso-fondo text-aviso' },
  pedidos: { nombre: 'pedidos', clase: 'bg-acento-fondo text-acento' },
  ventas: { nombre: 'reportes', clase: 'bg-exito-fondo text-exito' },
};

/** «Resumen del día»: lo que conviene atender hoy, priorizado por el asistente, con un botón para actuar en cada punto. Si el asistente no está activado, no se muestra. */
export function ResumenDelDia() {
  const cliente = useQueryClient();
  const capacidades = useQuery({ queryKey: ['asistente', 'capacidades'], queryFn: obtenerCapacidadesDelAsistente, staleTime: 300_000, retry: false });
  const activo = capacidades.data?.disponible === true;
  // Cerrado por defecto: el asistente (que cuesta) solo trabaja cuando la persona lo despliega.
  const [abierto, setAbierto] = useState(false);
  const resumen = useQuery({ queryKey: ['asistente', 'resumen-del-dia'], queryFn: () => obtenerResumenDelDia(), enabled: activo && abierto, staleTime: 300_000, retry: false });
  const actualizar = useMutation({ mutationFn: () => obtenerResumenDelDia(true), onSuccess: (r) => cliente.setQueryData(['asistente', 'resumen-del-dia'], r) });
  const [redactando, setRedactando] = useState<{ comercioId: number; nombre: string; motivo: Motivo } | null>(null);

  if (!activo || resumen.isError) return null;
  const r = resumen.data;
  const ocupado = resumen.isLoading || actualizar.isPending;

  return (
    <section aria-label="Resumen del día" className="flex flex-col gap-3 rounded-tarjeta border border-linea bg-superficie p-4 shadow-suave">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-acento-fondo text-acento">
            <Icono nombre="chispa" tamano={13} grosor={2.2} />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold">Resumen del día</span>
            {!abierto && <span className="block text-[12px] text-apagado">Tocá para que el asistente te diga qué atender hoy</span>}
          </span>
          <span aria-hidden="true" className={`ml-auto text-apagado transition-transform ${abierto ? 'rotate-180' : ''}`}>
            ▾
          </span>
        </button>
        {abierto && (
          <button type="button" onClick={() => actualizar.mutate()} disabled={ocupado} className="h-8 shrink-0 rounded-full px-3 text-[12.5px] font-semibold text-tinta-2 hover:bg-suave disabled:opacity-60">
            {actualizar.isPending ? 'Actualizando…' : 'Actualizar'}
          </button>
        )}
      </div>
      {abierto && actualizar.isError && <Alerta tipo="error">{actualizar.error instanceof ErrorApi ? actualizar.error.message : 'No se pudo actualizar el resumen.'}</Alerta>}
      {!abierto ? null : !r ? (
        <div role="status" aria-label="Preparando el resumen" className="flex flex-col gap-2">
          <div className="h-4 w-4/5 animate-pulse rounded bg-suave-2" />
          <div className="h-4 w-3/5 animate-pulse rounded bg-suave-2" />
          <div className="h-12 animate-pulse rounded-chico bg-suave-2" />
        </div>
      ) : (
        <>
          <p className="m-0 text-[14px] leading-relaxed text-tinta-2">{r.resumen}</p>
          {r.prioridades.length > 0 && (
            <ul aria-label="Para atender hoy" className="m-0 flex list-none flex-col gap-2 p-0">
              {r.prioridades.map((p) => {
                const icono = ICONO[p.tipo];
                const accion = p.accion;
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-chico bg-suave-2 p-3">
                    <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full ${icono.clase}`}>
                      <Icono nombre={icono.nombre} tamano={15} grosor={2} />
                    </span>
                    <div className="flex min-w-0 flex-1 basis-[220px] flex-col gap-0.5">
                      <span className="text-[13.5px] font-medium leading-snug">{p.texto}</span>
                      <span className="text-[12px] text-apagado">{p.detalle}</span>
                    </div>
                    {accion?.tipo === 'mensaje' && (
                      <Boton variante="secundario" className="h-9! text-[12.5px]!" onClick={() => setRedactando({ comercioId: accion.comercioId, nombre: accion.nombre, motivo: accion.motivo })}>
                        {accion.motivo === 'cobranza' ? 'Recordar pago' : 'Escribirle'}
                      </Boton>
                    )}
                    {accion?.tipo === 'ir' && (
                      <Link to={accion.ruta} className="inline-flex h-9 items-center rounded-chico border border-borde-2 bg-superficie px-3 text-[12.5px] font-semibold text-tinta shadow-suave">
                        {accion.texto}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 text-[11.5px] text-apagado">{r.redactadoPor === 'ia' ? 'Priorizado y redactado por el asistente con los datos de hoy.' : 'Armado con los datos de hoy.'}</p>
        </>
      )}
      {redactando && <ModalMensaje {...redactando} onCerrar={() => setRedactando(null)} />}
    </section>
  );
}
