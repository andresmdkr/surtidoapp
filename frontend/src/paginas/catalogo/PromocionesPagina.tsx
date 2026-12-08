import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ErrorApi } from '../../api/cliente';
import { editarLote, editarPromocion, eliminarLote, eliminarPromocion, ETIQUETA_ESTADO_PROMOCION, listarPromociones, type EstadoPromocion, type Promocion } from '../../api/promociones';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { CargandoFilas, EstadoVacio } from '../../componentes/EstadoVacio';
import { Icono } from '../../componentes/Icono';
import { ImagenDeProducto } from '../../componentes/IlustracionDeProducto';
import { Insignia } from '../../componentes/Insignia';
import { Modal } from '../../componentes/Modal';
import { BotonFlotante } from '../../componentes/movil/BotonFlotante';
import { SelloDescuento } from '../../componentes/Oferta';
import { Pestanas } from '../../componentes/Pestanas';
import { Encabezado } from '../../layout/Encabezado';
import { describirPresentacion, formatearFecha, formatearMoneda } from '../../utilidades/formato';
import { PromocionFormulario } from './PromocionFormulario';

const PESTANAS = [
  { id: 'vigentes', etiqueta: 'Vigentes', estados: ['vigente'] },
  { id: 'programadas', etiqueta: 'Programadas', estados: ['programada'] },
  { id: 'pausadas', etiqueta: 'Pausadas', estados: ['pausada'] },
  { id: 'terminadas', etiqueta: 'Terminadas', estados: ['vencida', 'sin_efecto'] },
  { id: 'todas', etiqueta: 'Todas', estados: [] },
] as const satisfies readonly { id: string; etiqueta: string; estados: readonly EstadoPromocion[] }[];
type IdPestana = (typeof PESTANAS)[number]['id'];

const TONO: Record<EstadoPromocion, 'exito' | 'acento' | 'neutro' | 'aviso'> = { vigente: 'exito', programada: 'acento', pausada: 'neutro', vencida: 'neutro', sin_efecto: 'aviso' };

const AYUDA_ESTADO: Partial<Record<EstadoPromocion, string>> = {
  sin_efecto: 'El precio normal bajó por debajo del de oferta: ya no baja nada. Editá el precio de oferta o pausala.',
};

/** Qué estado representa a un grupo de ofertas cuando no todas están igual (el más «vivo» manda). */
const PRECEDENCIA: EstadoPromocion[] = ['vigente', 'programada', 'pausada', 'sin_efecto', 'vencida'];

/** Una oferta suelta o las ofertas cargadas juntas (varios productos con el mismo descuento). */
type Elemento = { tipo: 'una'; promo: Promocion } | { tipo: 'lote'; lote: string; items: Promocion[] };

function agrupar(promociones: Promocion[]): Elemento[] {
  const lotes = new Map<string, Promocion[]>();
  const elementos: Elemento[] = [];
  for (const p of promociones) {
    if (!p.lote) {
      elementos.push({ tipo: 'una', promo: p });
      continue;
    }
    const items = lotes.get(p.lote);
    if (items) items.push(p);
    else {
      const nuevos = [p];
      lotes.set(p.lote, nuevos);
      elementos.push({ tipo: 'lote', lote: p.lote, items: nuevos });
    }
  }
  return elementos;
}

const estadoDe = (e: Elemento): EstadoPromocion => (e.tipo === 'una' ? e.promo.estado : (PRECEDENCIA.find((s) => e.items.some((i) => i.estado === s)) ?? 'vigente'));
const nombreDelLote = (items: Promocion[]): string => items[0]?.titulo ?? `Promoción de ${items.length} productos`;

function DescuentoDelLote({ items }: { items: Promocion[] }) {
  const pcts = items.map((i) => i.descuento);
  const min = Math.min(...pcts);
  const max = Math.max(...pcts);
  return (
    <span className="inline-flex items-center rounded-[6px] bg-error px-2 py-0.5 text-[12px] font-bold text-white shadow-suave" aria-label={min === max ? `${min} por ciento de descuento` : `de ${min} a ${max} por ciento de descuento`}>
      {min === max ? `−${min}%` : `−${min}% a −${max}%`}
    </span>
  );
}

/** Ofertas: productos con un precio especial por unos días. El comercio las ve en «Ofertas» y en el catálogo. */
export function PromocionesPagina() {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  // Al crear una promoción en su pantalla se vuelve acá con el aviso y la pestaña donde quedó.
  const llegada = (useLocation().state ?? null) as { aviso?: { tipo: 'exito' | 'aviso' | 'error'; texto: string }; pestana?: IdPestana } | null;
  const [pestana, setPestana] = useState<IdPestana>(llegada?.pestana ?? 'vigentes');
  const [formulario, setFormulario] = useState<{ promocion?: Promocion; grupo?: Promocion[] } | null>(null);
  const [aBorrar, setABorrar] = useState<Elemento | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso' | 'error'; texto: string } | null>(llegada?.aviso ?? null);

  const promociones = useQuery({ queryKey: ['promociones'], queryFn: listarPromociones });
  const refrescar = async (): Promise<void> => {
    await Promise.all(['promociones', 'catalogo'].map((clave) => cliente.invalidateQueries({ queryKey: [clave] })));
  };
  const alFallar = (e: unknown): void => setAviso({ tipo: 'error', texto: e instanceof ErrorApi ? e.message : 'No se pudo completar la acción. Intentá de nuevo.' });

  const alternar = useMutation({
    mutationFn: async (e: Elemento): Promise<Promocion[]> => (e.tipo === 'una' ? [await editarPromocion(e.promo.id, { activa: !e.promo.activa })] : editarLote(e.lote, { activa: !e.items.every((i) => i.activa) })),
    onSuccess: async (lista, e) => {
      const nombre = e.tipo === 'una' ? `la oferta de ${e.promo.producto.nombre}` : `la promoción «${nombreDelLote(e.items)}»`;
      setAviso({ tipo: 'exito', texto: lista[0]?.activa ? `${nombre[0]!.toUpperCase()}${nombre.slice(1)} volvió a estar activa.` : `Pausamos ${nombre}: ya no se muestra ni se aplica.` });
      await refrescar();
    },
    onError: alFallar,
  });
  const borrar = useMutation({
    mutationFn: (e: Elemento) => (e.tipo === 'una' ? eliminarPromocion(e.promo.id) : eliminarLote(e.lote)),
    onSuccess: async (_r, e) => {
      setABorrar(null);
      setAviso({ tipo: 'exito', texto: e.tipo === 'una' ? `Borramos la oferta de ${e.promo.producto.nombre}.` : `Borramos la promoción «${nombreDelLote(e.items)}».` });
      await refrescar();
    },
    onError: (e) => {
      setABorrar(null);
      alFallar(e);
    },
  });

  const todas = agrupar(promociones.data ?? []);
  const deLaPestana = (id: IdPestana): Elemento[] => {
    const { estados } = PESTANAS.find((p) => p.id === id)!;
    return estados.length === 0 ? todas : todas.filter((e) => (estados as readonly EstadoPromocion[]).includes(estadoDe(e)));
  };
  const visibles = deLaPestana(pestana);
  const claveDe = (e: Elemento): string => (e.tipo === 'una' ? `p${e.promo.id}` : `l${e.lote}`);
  const pausando = (e: Elemento): boolean => alternar.isPending && alternar.variables !== undefined && claveDe(alternar.variables) === claveDe(e);

  return (
    <>
      <Encabezado titulo="Promociones" subtitulo="Poné productos en oferta por unos días: los comercios ven el precio normal tachado y el de oferta, y sus pedidos se arman con el de oferta." />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pestanas etiqueta="Estado de las ofertas" pestanas={PESTANAS.map((p) => ({ id: p.id, texto: p.etiqueta, contador: deLaPestana(p.id).length }))} activa={pestana} onCambiar={setPestana} />
        <BotonFlotante texto="Nueva promoción" onClick={() => navegar('/promociones/nueva')} />
      </div>

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}
      {promociones.isError && <Alerta tipo="error">No se pudieron cargar las promociones. Revisá tu conexión e intentá de nuevo.</Alerta>}
      {promociones.isLoading && <CargandoFilas filas={4} />}

      {promociones.data && visibles.length === 0 && (
        <EstadoVacio
          icono="oferta"
          titulo={todas.length === 0 ? 'Todavía no hay promociones' : 'No hay promociones en esta pestaña'}
          accion={todas.length === 0 ? <Boton onClick={() => navegar('/promociones/nueva')}>Crear la primera</Boton> : undefined}
        >
          {todas.length === 0 ? 'Elegí uno o varios productos, ponele un precio o un descuento y las fechas: los comercios los ven en «Ofertas».' : 'Probá con otra pestaña.'}
        </EstadoVacio>
      )}

      {visibles.length > 0 && (
        <ul aria-label="Promociones" className="m-0 flex list-none flex-col gap-3 p-0 lg:grid lg:grid-cols-2 lg:items-start">
          {visibles.map((e) => {
            const estado = estadoDe(e);
            const items = e.tipo === 'una' ? [e.promo] : e.items;
            const primera = items[0]!;
            const abierto = abiertos.has(claveDe(e));
            const nombreAccion = e.tipo === 'una' ? `la oferta de ${e.promo.producto.nombre}` : `la promoción ${nombreDelLote(e.items)}`;
            const todasActivas = items.every((i) => i.activa);
            return (
              <li key={claveDe(e)} className={`flex flex-col gap-3 rounded-tarjeta border border-linea bg-superficie p-4 shadow-suave ${estado === 'vencida' || estado === 'pausada' ? 'opacity-80' : ''}`}>
                <div className="flex items-start gap-3">
                  <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-linea bg-suave text-apagado">
                    {e.tipo === 'una' ? <ImagenDeProducto url={e.promo.producto.imagenUrl} nombre={e.promo.producto.nombre} recortar /> : <Icono nombre="oferta" tamano={18} />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h3 className="m-0 text-[15px] leading-snug font-semibold">{e.tipo === 'una' ? e.promo.producto.nombre : nombreDelLote(e.items)}</h3>
                    <span className="text-[12.5px] text-apagado">{e.tipo === 'una' ? describirPresentacion(e.promo.producto.unidadVenta, e.promo.producto.unidadesPorBulto) : `${e.items.length} productos con el mismo descuento`}</span>
                  </div>
                  <Insignia tono={TONO[estado]}>{ETIQUETA_ESTADO_PROMOCION[estado]}</Insignia>
                </div>

                {e.tipo === 'una' ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <s className="text-[14px] text-apagado">{formatearMoneda(e.promo.precioNormal)}</s>
                    <span className="text-[20px] font-bold tracking-[-0.02em] text-error">{formatearMoneda(e.promo.precioPromocional)}</span>
                    <SelloDescuento precioNormal={e.promo.precioNormal} precio={e.promo.precioPromocional} />
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <DescuentoDelLote items={e.items} />
                    <button
                      type="button"
                      aria-expanded={abierto}
                      onClick={() => setAbiertos((actual) => { const copia = new Set(actual); if (copia.has(claveDe(e))) copia.delete(claveDe(e)); else copia.add(claveDe(e)); return copia; })}
                      className="flex min-h-9 cursor-pointer items-center gap-1 rounded-chico border-0 bg-transparent px-1 text-[13px] font-semibold text-acento hover:underline"
                    >
                      {abierto ? 'Ocultar los productos' : `Ver los ${e.items.length} productos`}
                      <Icono nombre="derecha" tamano={13} grosor={2.4} className={`transition-transform duration-200 ${abierto ? '-rotate-90' : 'rotate-90'}`} />
                    </button>
                  </div>
                )}

                {e.tipo === 'lote' && abierto && (
                  <ul aria-label={`Productos de ${nombreDelLote(e.items)}`} className="anim-entra m-0 flex max-h-64 list-none flex-col divide-y divide-linea-2 overflow-y-auto rounded-chico border border-linea p-0">
                    {e.items.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                        <span className="min-w-0 truncate font-medium">{i.producto.nombre}</span>
                        <span className="shrink-0">
                          <s className="text-apagado">{formatearMoneda(i.precioNormal)}</s> <strong className="text-error">{formatearMoneda(i.precioPromocional)}</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <p className="m-0 text-[13px] text-tinta-3">
                  Del {formatearFecha(primera.desde)} al {formatearFecha(primera.hasta)}
                </p>
                {e.tipo === 'una' && AYUDA_ESTADO[estado] && <p className="m-0 rounded-chico bg-aviso-fondo px-3 py-2 text-[12.5px] text-[#8a5610]">{AYUDA_ESTADO[estado]}</p>}
                {e.tipo === 'lote' && items.some((i) => i.estado === 'sin_efecto') && (
                  <p className="m-0 rounded-chico bg-aviso-fondo px-3 py-2 text-[12.5px] text-[#8a5610]">
                    En {items.filter((i) => i.estado === 'sin_efecto').length} {items.filter((i) => i.estado === 'sin_efecto').length === 1 ? 'producto' : 'productos'} el precio normal bajó por debajo del de oferta: ya no baja nada. Editá el descuento.
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Boton variante="secundario" className="flex-1 lg:flex-none" aria-label={`Editar ${nombreAccion}`} onClick={() => setFormulario(e.tipo === 'una' ? { promocion: e.promo } : { grupo: e.items })}>
                    Editar
                  </Boton>
                  {estado !== 'vencida' && (
                    <Boton variante="secundario" className="flex-1 lg:flex-none" aria-label={`${todasActivas ? 'Pausar' : 'Activar'} ${nombreAccion}`} cargando={pausando(e)} onClick={() => alternar.mutate(e)}>
                      <Icono nombre={todasActivas ? 'pausa' : 'play'} tamano={15} />
                      {todasActivas ? 'Pausar' : 'Activar'}
                    </Boton>
                  )}
                  {items.every((i) => i.estado === 'programada') && (
                    <Boton variante="fantasma" className="text-error! hover:bg-error-fondo!" aria-label={`Borrar ${nombreAccion}`} onClick={() => setABorrar(e)}>
                      Borrar
                    </Boton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {formulario && (
        <PromocionFormulario
          promocion={formulario.promocion}
          grupo={formulario.grupo}
          onCerrar={() => setFormulario(null)}
          onGuardado={async (lista) => {
            setFormulario(null);
            const primera = lista[0]!;
            setAviso({ tipo: 'exito', texto: lista.length > 1 ? `Guardamos los cambios de la promoción «${primera.titulo ?? `${lista.length} productos`}».` : `Guardamos los cambios de la oferta de ${primera.producto.nombre}.` });
            await refrescar();
          }}
        />
      )}

      {aBorrar && (
        <Modal titulo={aBorrar.tipo === 'una' ? '¿Borrar esta oferta?' : '¿Borrar esta promoción?'} etiqueta={aBorrar.tipo === 'una' ? aBorrar.promo.producto.nombre : nombreDelLote(aBorrar.items)} onCerrar={() => setABorrar(null)} ancho={440}>
          <p className="m-0 text-[13.5px] leading-relaxed text-tinta-2">
            {aBorrar.tipo === 'una' ? 'La oferta todavía no empezó' : `La promoción todavía no empezó (son ${aBorrar.items.length} productos)`}, así que no la usó ningún pedido: se borra del todo. Si solo querés que no rija por ahora, usá «Pausar».
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Boton variante="secundario" onClick={() => setABorrar(null)}>
              No, dejarla
            </Boton>
            <Boton className="bg-error hover:bg-[#c93a3f]" cargando={borrar.isPending} onClick={() => borrar.mutate(aBorrar)}>
              Sí, borrarla
            </Boton>
          </div>
        </Modal>
      )}
    </>
  );
}
