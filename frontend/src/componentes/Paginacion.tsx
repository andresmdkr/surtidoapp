import { Boton } from './Boton';

interface Props {
  pagina: number;
  limite: number;
  total: number;
  onCambiar: (pagina: number) => void;
}

/** "Mostrando 21–40 de 115" con botones para ir a la página anterior y a la siguiente. */
export function Paginacion({ pagina, limite, total, onCambiar }: Props) {
  if (total === 0) return null;
  const desde = (pagina - 1) * limite + 1;
  const hasta = Math.min(pagina * limite, total);
  const ultima = Math.max(1, Math.ceil(total / limite));
  return (
    <nav aria-label="Paginación" className="flex flex-col gap-2.5 pt-3 text-[12.5px] text-apagado sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <span className="text-center sm:text-left">
        Mostrando {desde}–{hasta} de {total}
      </span>
      {ultima > 1 && (
        <div className="flex items-center gap-2">
          <Boton variante="secundario" className="h-10 flex-1 px-3 sm:h-8 sm:flex-none" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>
            Anterior
          </Boton>
          <span aria-live="polite" className="min-w-12 text-center text-[13px] font-semibold text-tinta-2">
            {pagina} / {ultima}
          </span>
          <Boton variante="secundario" className="h-10 flex-1 px-3 sm:h-8 sm:flex-none" disabled={pagina >= ultima} onClick={() => onCambiar(pagina + 1)}>
            Siguiente
          </Boton>
        </div>
      )}
    </nav>
  );
}
