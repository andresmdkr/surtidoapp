export function PantallaCarga({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-fondo text-[13px] text-apagado">
      <span aria-hidden="true" className="mr-3 size-4 animate-spin rounded-full border-2 border-apagado border-t-transparent" />
      {texto}
    </div>
  );
}
