import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ALICUOTAS_IVA,
  crearProducto,
  editarProducto,
  leerEtiqueta,
  obtenerCapacidadesDeEtiqueta,
  quitarImagenProducto,
  subirImagenProducto,
  UNIDADES_VENTA,
  type Categoria,
  type DatosProducto,
  type Producto,
  type UnidadVenta,
} from '../../api/catalogo';
import { ErrorApi } from '../../api/cliente';
import { crearEtiqueta, listarEtiquetas } from '../../api/etiquetas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Campo } from '../../componentes/Campo';
import { Icono } from '../../componentes/Icono';
import { Modal } from '../../componentes/Modal';
import { Selector } from '../../componentes/Selector';
import { formatearAlicuota, formatearMoneda, parsearImporte } from '../../utilidades/formato';
import { ErrorDeImagen, prepararImagen } from '../../utilidades/imagen';


type Errores = Partial<Record<'nombre' | 'codigo' | 'categoriaId' | 'unidadesPorBulto' | 'precio' | 'stockMinimo' | 'stockInicial' | 'imagen' | 'general', string>>;

const CAMPOS_CON_ERROR = ['nombre', 'codigo', 'categoriaId', 'unidadesPorBulto', 'precio', 'stockMinimo', 'stockInicial'];

const aEntero = (texto: string): number | null => (/^\d{1,7}$/.test(texto.trim()) ? Number(texto.trim()) : null);

interface Props {
  /** Si se indica, se edita; si no, se crea uno nuevo. */
  producto?: Producto | undefined;
  categorias: Categoria[];
  onCerrar: () => void;
  onGuardado: (producto: Producto) => void;
  /** Foto con la que se abre el formulario (ya achicada): el asistente la lee apenas se abre. */
  fotoInicial?: File | undefined;
}

export function ProductoFormulario({ producto, categorias, onCerrar, onGuardado, fotoInicial }: Props) {
  const editando = Boolean(producto);
  const clienteConsultas = useQueryClient();
  const selectorImagen = useRef<HTMLInputElement>(null);

  const [nombre, setNombre] = useState(producto?.nombre ?? '');
  const [codigo, setCodigo] = useState(producto?.codigo ?? '');
  const [categoriaId, setCategoriaId] = useState(producto?.categoriaId ? String(producto.categoriaId) : '');
  const [descripcion, setDescripcion] = useState(producto?.descripcion ?? '');
  const [unidadVenta, setUnidadVenta] = useState<UnidadVenta>(producto?.unidadVenta ?? 'unidad');
  const [unidadesPorBulto, setUnidadesPorBulto] = useState(String(producto?.unidadesPorBulto ?? 1));
  const [precio, setPrecio] = useState(producto ? String(Number(producto.precio)).replace('.', ',') : '');
  const [alicuotaIva, setAlicuotaIva] = useState(String(producto?.alicuotaIva ?? 21));
  const [stockMinimo, setStockMinimo] = useState(String(producto?.stockMinimo ?? 0));
  const [stockInicial, setStockInicial] = useState('0');
  const [activo, setActivo] = useState(producto?.activo ?? true);
  const [etiquetaIds, setEtiquetaIds] = useState<number[]>(producto?.etiquetas.map((e) => e.id) ?? []);
  const [nuevaEtiqueta, setNuevaEtiqueta] = useState('');
  const [errorEtiqueta, setErrorEtiqueta] = useState<string | null>(null);
  const etiquetas = useQuery({ queryKey: ['etiquetas'], queryFn: listarEtiquetas });
  const alternarEtiqueta = (id: number): void => setEtiquetaIds((actual) => (actual.includes(id) ? actual.filter((x) => x !== id) : [...actual, id]));
  const crearYAgregar = useMutation({
    mutationFn: () => crearEtiqueta(nuevaEtiqueta.trim()),
    onSuccess: async (creada) => {
      setNuevaEtiqueta('');
      setErrorEtiqueta(null);
      setEtiquetaIds((actual) => [...actual, creada.id]);
      await clienteConsultas.invalidateQueries({ queryKey: ['etiquetas'] });
    },
    onError: (e) => setErrorEtiqueta(e instanceof ErrorApi ? (e.codigo === 'ETIQUETA_EN_USO' ? 'Ya existe una etiqueta con ese nombre: elegila de la lista' : e.message) : 'No se pudo crear la etiqueta.'),
  });
  const [archivo, setArchivo] = useState<File | null>(fotoInicial ?? null);
  const [quitarImagen, setQuitarImagen] = useState(false);
  const [errores, setErrores] = useState<Errores>({});
  // «Completar con el asistente»: lee la etiqueta de la foto elegida y propone los datos de la ficha (la persona los revisa).
  const capacidadesEtiqueta = useQuery({ queryKey: ['productos', 'leer-etiqueta'], queryFn: obtenerCapacidadesDeEtiqueta, staleTime: 300_000, retry: false });
  const [lectura, setLectura] = useState<{ tipo: 'ok' | 'aviso'; texto: string } | null>(null);
  const leyendoInicial = useRef(false);
  const leer = useMutation({
    mutationFn: (foto: File) => leerEtiqueta(foto),
    onSuccess: (r) => {
      if (!r.legible) return setLectura({ tipo: 'aviso', texto: r.motivo ?? 'No se pudo leer un producto en la foto.' });
      const completados: string[] = [];
      if (r.nombre) {
        setNombre(r.nombre);
        completados.push('nombre');
      }
      if (r.descripcion) {
        setDescripcion(r.descripcion);
        completados.push('descripción');
      }
      if (r.categoriaId && categorias.some((c) => c.id === r.categoriaId)) {
        setCategoriaId(String(r.categoriaId));
        completados.push('categoría');
      }
      if (r.unidadesPorBulto) {
        setUnidadesPorBulto(String(r.unidadesPorBulto));
        completados.push('unidades por bulto');
      }
      setErrores((e) => ({ ...e, nombre: undefined, unidadesPorBulto: undefined }));
      setLectura({ tipo: 'ok', texto: `Completé ${completados.join(', ')}. Revisalo antes de guardar: el asistente puede equivocarse.` });
    },
    onError: (e) => setLectura({ tipo: 'aviso', texto: e instanceof ErrorApi ? e.message : 'No se pudo leer la foto. Probá de nuevo.' }),
  });
  const { mutate: leerFoto } = leer;
  useEffect(() => {
    if (!fotoInicial || leyendoInicial.current) return;
    leyendoInicial.current = true;
    leerFoto(fotoInicial);
  }, [fotoInicial, leerFoto]);
  // El mensaje de error de un campo desaparece apenas la persona lo vuelve a editar.
  const limpiar = (campo: keyof Errores): void => setErrores((e) => (e[campo] ? { ...e, [campo]: undefined } : e));

  // La vista previa del archivo elegido se crea una sola vez y se libera al cambiarlo o cerrar el formulario.
  const urlArchivo = useMemo(() => (archivo ? URL.createObjectURL(archivo) : null), [archivo]);
  useEffect(() => {
    return () => {
      if (urlArchivo) URL.revokeObjectURL(urlArchivo);
    };
  }, [urlArchivo]);
  const vistaPrevia = urlArchivo ?? (quitarImagen ? null : (producto?.imagenUrl ?? null));
  const precioNormalizado = parsearImporte(precio);
  const neto = precioNormalizado ? Number(precioNormalizado) / (1 + Number(alicuotaIva) / 100) : null;

  const guardar = useMutation({
    mutationFn: async (datos: DatosProducto): Promise<Producto> => {
      let resultado = producto ? await editarProducto(producto.id, datos) : await crearProducto(datos);
      // La imagen se maneja aparte: ya existe el producto, así que se sube o se quita después de guardarlo.
      if (archivo) resultado = await subirImagenProducto(resultado.id, archivo);
      else if (quitarImagen && producto?.imagenUrl) resultado = await quitarImagenProducto(resultado.id);
      return resultado;
    },
    onSuccess: async (guardado) => {
      await Promise.all(['productos', 'catalogo', 'categorias', 'stock'].map((clave) => clienteConsultas.invalidateQueries({ queryKey: [clave] })));
      onGuardado(guardado);
    },
    onError: (error) => {
      if (error instanceof ErrorApi) {
        if (error.codigo === 'CODIGO_EN_USO') return setErrores({ codigo: 'Ya existe un producto con ese código' });
        if (error.codigo === 'DATOS_INVALIDOS' && error.detalles?.length) {
          const porCampo: Errores = {};
          for (const d of error.detalles) porCampo[(CAMPOS_CON_ERROR.includes(d.campo) ? d.campo : 'general') as keyof Errores] = d.mensaje;
          return setErrores(porCampo);
        }
        return setErrores({ general: error.message });
      }
      setErrores({ general: 'No se pudo guardar el producto. Intentá de nuevo.' });
    },
  });

  async function elegirImagen(lista: FileList | null): Promise<void> {
    const elegido = lista?.[0];
    if (!elegido) return;
    setErrores((e) => ({ ...e, imagen: undefined }));
    let preparada: File;
    try {
      preparada = await prepararImagen(elegido); // si pesa más de 2 MB (o no es JPG, PNG o WebP) se achica y se convierte
    } catch (e) {
      return setErrores((previos) => ({ ...previos, imagen: e instanceof ErrorDeImagen ? e.message : 'No se pudo preparar la imagen.' }));
    }
    setArchivo(preparada);
    setQuitarImagen(false);
    setLectura(null);
  }

  function enviar(evento: FormEvent): void {
    evento.preventDefault();
    const nuevos: Errores = {};
    if (nombre.trim().length < 2) nuevos.nombre = 'Escribí el nombre del producto';
    if (!precioNormalizado || Number(precioNormalizado) <= 0) nuevos.precio = 'Escribí un precio válido, mayor a cero';
    const bulto = aEntero(unidadesPorBulto);
    if (bulto === null || bulto < 1) nuevos.unidadesPorBulto = 'Tiene que ser un número entero, al menos 1';
    const minimo = aEntero(stockMinimo);
    if (minimo === null) nuevos.stockMinimo = 'Tiene que ser un número entero, 0 o más';
    const inicial = aEntero(stockInicial);
    if (!editando && inicial === null) nuevos.stockInicial = 'Tiene que ser un número entero, 0 o más';
    setErrores((previos) => ({ imagen: previos.imagen, ...nuevos }));
    if (Object.keys(nuevos).length > 0) return;

    guardar.mutate({
      nombre: nombre.trim(),
      codigo: codigo.trim() || null,
      descripcion: descripcion.trim() || null,
      categoriaId: categoriaId ? Number(categoriaId) : null,
      unidadVenta,
      unidadesPorBulto: bulto!,
      precio: precioNormalizado!,
      alicuotaIva: Number(alicuotaIva),
      stockMinimo: minimo!,
      etiquetaIds,
      ...(editando ? { activo } : { stockInicial: inicial! }),
    });
  }

  return (
    <Modal titulo={editando ? 'Editar producto' : 'Nuevo producto'} etiqueta={editando ? (producto?.codigo ?? 'Producto') : 'Catálogo'} onCerrar={onCerrar} ancho={640}>
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        {leer.isPending && <Alerta tipo="info">El asistente está leyendo la etiqueta de la foto…</Alerta>}
        {lectura && <Alerta tipo={lectura.tipo === 'ok' ? 'exito' : 'aviso'}>{lectura.texto}</Alerta>}

        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Campo etiqueta="Nombre" value={nombre} onChange={(e) => {
              setNombre(e.target.value);
              limpiar('nombre');
            }} error={errores.nombre} maxLength={100} autoComplete="off" />
          <Campo etiqueta="Código" value={codigo} onChange={(e) => {
              setCodigo(e.target.value);
              limpiar('codigo');
            }} error={errores.codigo} maxLength={40} autoComplete="off" ayuda="Opcional" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Selector etiqueta="Categoría" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Sin categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Selector>
          <div className="grid grid-cols-2 gap-3">
            <Selector etiqueta="Se vende por" value={unidadVenta} onChange={(e) => setUnidadVenta(e.target.value as UnidadVenta)}>
              {UNIDADES_VENTA.map((u) => (
                <option key={u} value={u}>
                  {u.charAt(0).toUpperCase() + u.slice(1)}
                </option>
              ))}
            </Selector>
            <Campo etiqueta="Unidades por bulto" inputMode="numeric" value={unidadesPorBulto} onChange={(e) => {
              setUnidadesPorBulto(e.target.value);
              limpiar('unidadesPorBulto');
            }} error={errores.unidadesPorBulto} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Campo
            etiqueta="Precio con IVA"
            inputMode="decimal"
            placeholder="0,00"
            value={precio}
            onChange={(e) => {
              setPrecio(e.target.value);
              limpiar('precio');
            }}
            error={errores.precio}
            ayuda={neto !== null ? `Sin IVA: ${formatearMoneda(neto, { centavos: true })}` : 'Por cada unidad de venta'}
          />
          <Selector etiqueta="IVA" value={alicuotaIva} onChange={(e) => setAlicuotaIva(e.target.value)}>
            {ALICUOTAS_IVA.map((a) => (
              <option key={a} value={a}>
                {formatearAlicuota(a)}
              </option>
            ))}
          </Selector>
          <Campo etiqueta="Stock mínimo" inputMode="numeric" value={stockMinimo} onChange={(e) => {
              setStockMinimo(e.target.value);
              limpiar('stockMinimo');
            }} error={errores.stockMinimo} ayuda="Avisa cuando baja de acá" />
        </div>

        {editando ? (
          <p className="m-0 rounded-chico bg-suave-2 px-3 py-2 text-[12.5px] text-tinta-3">
            Stock actual: <strong className="text-tinta">{producto?.stock}</strong>. Para cambiarlo, registrá un movimiento en la sección Stock.
          </p>
        ) : (
          <Campo etiqueta="Stock inicial" inputMode="numeric" value={stockInicial} onChange={(e) => {
              setStockInicial(e.target.value);
              limpiar('stockInicial');
            }} error={errores.stockInicial} ayuda="Si es mayor a cero, se registra como un ingreso." className="sm:max-w-[200px]" />
        )}

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[12.5px] font-semibold text-tinta-2">Etiquetas</legend>
          {(etiquetas.data?.length ?? 0) > 0 ? (
            <div role="group" aria-label="Etiquetas del producto" className="flex flex-wrap gap-2">
              {etiquetas.data!.map((t) => {
                const puesta = etiquetaIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={puesta}
                    onClick={() => alternarEtiqueta(t.id)}
                    className={`h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${puesta ? 'border-acento bg-acento text-white' : 'border-borde-2 bg-superficie text-tinta-2 hover:bg-suave-2'}`}
                  >
                    {t.nombre}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-[12.5px] text-apagado">Todavía no hay etiquetas: creá la primera acá abajo.</p>
          )}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Campo
                etiqueta="Nueva etiqueta"
                maxLength={40}
                placeholder="Ej.: Arcor, Sin TACC…"
                value={nuevaEtiqueta}
                onChange={(e) => {
                  setNuevaEtiqueta(e.target.value);
                  setErrorEtiqueta(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (nuevaEtiqueta.trim().length >= 2) crearYAgregar.mutate();
                  }
                }}
                error={errorEtiqueta ?? undefined}
                autoComplete="off"
              />
            </div>
            <Boton variante="secundario" className="mb-0.5" cargando={crearYAgregar.isPending} disabled={nuevaEtiqueta.trim().length < 2} onClick={() => crearYAgregar.mutate()}>
              Crear y poner
            </Boton>
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="descripcion-producto" className="text-[12.5px] font-semibold text-tinta-2">
            Descripción
          </label>
          <textarea
            id="descripcion-producto"
            rows={2}
            maxLength={1000}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            className="w-full resize-y rounded-chico border border-borde bg-superficie px-3 py-2 text-[13.5px] focus:border-acento focus:outline-none focus:ring-3 focus:ring-acento/15"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-tinta-2">Imagen</span>
          <div className="flex items-center gap-3">
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-borde bg-suave text-apagado">
              {vistaPrevia ? <img src={vistaPrevia} alt="Vista previa del producto" className="size-full object-cover" /> : <Icono nombre="catalogo" tamano={22} />}
            </span>
            <div className="flex flex-col items-start gap-1.5">
              <input ref={selectorImagen} type="file" accept="image/*" className="sr-only" aria-label="Elegir imagen" onChange={(e) => void elegirImagen(e.target.files)} />
              <div className="flex gap-2">
                <Boton variante="secundario" className="h-8 px-3" onClick={() => selectorImagen.current?.click()}>
                  {vistaPrevia ? 'Cambiar imagen' : 'Subir imagen'}
                </Boton>
                {vistaPrevia && (
                  <Boton
                    variante="fantasma"
                    className="h-8 px-3"
                    onClick={() => {
                      setArchivo(null);
                      setQuitarImagen(true);
                    }}
                  >
                    Quitar
                  </Boton>
                )}
              </div>
              {archivo && capacidadesEtiqueta.data?.disponible && (
                <Boton variante="secundario" className="h-8 px-3" cargando={leer.isPending} onClick={() => leer.mutate(archivo)}>
                  <Icono nombre="chispa" tamano={13} grosor={2.2} />
                  {leer.isPending ? 'Leyendo la etiqueta…' : 'Completar con el asistente'}
                </Boton>
              )}
              <span className="text-[12px] text-apagado">Sacá o elegí cualquier foto: si pesa más de 2 MB se achica sola.</span>
            </div>
          </div>
          {errores.imagen && (
            <p role="alert" className="m-0 text-[12px] text-error">
              {errores.imagen}
            </p>
          )}
        </div>

        {editando && (
          <label className="flex items-center gap-2.5 text-[13px]">
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} className="size-4 accent-acento" />
            <span>
              <strong>Producto activo.</strong> <span className="text-apagado">Si lo desactivás, deja de aparecer en el catálogo de los comercios.</span>
            </span>
          </label>
        )}

        <div className="flex justify-end gap-2.5 border-t border-linea pt-4">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardar.isPending}>
            {editando ? 'Guardar cambios' : 'Crear producto'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
