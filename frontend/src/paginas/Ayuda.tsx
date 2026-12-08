import { Encabezado } from '../layout/Encabezado';

export function Ayuda() {
  return (
    <>
      <Encabezado titulo="Ayuda" subtitulo="Respuestas rápidas sobre el uso del sistema." />
      <section className="flex max-w-xl flex-col gap-5 text-[13.5px] leading-relaxed text-tinta-2">
        <div>
          <h2 className="m-0 mb-1 text-[15px] font-semibold text-tinta">¿Olvidaste tu contraseña?</h2>
          <p className="m-0">Desde la pantalla de ingreso, tocá “¿Olvidaste tu contraseña?” y te mandamos un enlace por email. Si no te llega, pedile a la distribuidora que te genere una contraseña temporal.</p>
        </div>
        <div>
          <h2 className="m-0 mb-1 text-[15px] font-semibold text-tinta">¿No tenés cuenta?</h2>
          <p className="m-0">Las cuentas las crea la distribuidora. Pedile que te dé de alta con tu email.</p>
        </div>
        <div>
          <h2 className="m-0 mb-1 text-[15px] font-semibold text-tinta">¿Ves algo raro o un error?</h2>
          <p className="m-0">Contanos qué estabas haciendo y en qué pantalla, así lo podemos revisar.</p>
        </div>
      </section>
    </>
  );
}
