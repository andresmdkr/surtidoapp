import { Link } from 'react-router';

export function NoEncontrada() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
      <p className="m-0 text-[13px] font-semibold text-acento">Error 404</p>
      <h1 className="m-0 font-serif text-[26px] font-medium">No encontramos esta página</h1>
      <p className="m-0 max-w-sm text-[13.5px] text-tinta-3">Puede que el enlace esté mal escrito o que la página ya no exista.</p>
      <Link to="/" className="text-[13px] font-semibold">
        Volver al inicio
      </Link>
    </div>
  );
}
