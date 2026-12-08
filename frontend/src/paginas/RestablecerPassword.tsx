import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { restablecerPasswordApi } from '../api/auth';
import { ErrorApi } from '../api/cliente';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { CampoPassword } from '../componentes/Campo';
import { validarPasswordNueva } from './FormularioCambioPassword';
import { PlantillaAcceso } from './PlantillaAcceso';

export function RestablecerPassword() {
  const [parametros] = useSearchParams();
  const token = parametros.get('token');
  const [password, setPassword] = useState('');
  const [repetir, setRepetir] = useState('');
  const [errores, setErrores] = useState<{ password?: string | undefined; repetir?: string | undefined; general?: string | undefined }>({});
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);

  async function enviar(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!token) return;
    const nuevos = {
      password: validarPasswordNueva(password, ''),
      repetir: repetir === password ? undefined : 'Las contraseñas no coinciden',
    };
    setErrores(nuevos);
    if (nuevos.password || nuevos.repetir) return;

    setEnviando(true);
    try {
      await restablecerPasswordApi(token, password);
      setListo(true);
    } catch (falla) {
      setErrores({
        general:
          falla instanceof ErrorApi && falla.codigo === 'TOKEN_INVALIDO'
            ? 'El enlace no es válido o ya venció. Pedí uno nuevo.'
            : falla instanceof ErrorApi
              ? falla.message
              : 'No se pudo cambiar la contraseña. Intentá de nuevo.',
      });
    } finally {
      setEnviando(false);
    }
  }

  if (!token) {
    return (
      <PlantillaAcceso titulo="Enlace incompleto" pie={<Link to="/olvide-password">Pedir un enlace nuevo</Link>}>
        <Alerta tipo="error">Falta el código del enlace. Abrilo desde el email que te enviamos o pedí uno nuevo.</Alerta>
      </PlantillaAcceso>
    );
  }

  return (
    <PlantillaAcceso titulo="Creá una contraseña nueva" pie={<Link to="/login">Volver a ingresar</Link>}>
      {listo ? (
        <div className="flex flex-col gap-4">
          <Alerta tipo="exito">Listo, ya podés ingresar con tu contraseña nueva.</Alerta>
          <Link to="/login" className="text-[13px] font-semibold">
            Ir a ingresar →
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void enviar(e)} noValidate className="flex flex-col gap-4">
          {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
          <CampoPassword etiqueta="Contraseña nueva" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} error={errores.password} ayuda="Mínimo 8 caracteres, con al menos una letra y un número." />
          <CampoPassword etiqueta="Repetí la contraseña" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} error={errores.repetir} />
          <Boton type="submit" cargando={enviando} anchoCompleto>
            Guardar contraseña
          </Boton>
        </form>
      )}
    </PlantillaAcceso>
  );
}
