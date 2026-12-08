import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../api/cliente';
import { useAuth } from '../auth/ContextoAuth';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { CampoPassword } from '../componentes/Campo';

/** Misma política que el servidor (que es quien la hace cumplir). */
export function validarPasswordNueva(nueva: string, actual: string): string | undefined {
  if (nueva.length < 8) return 'Tiene que tener al menos 8 caracteres';
  if (nueva.length > 128) return 'No puede superar los 128 caracteres';
  if (!/[A-Za-z]/.test(nueva) || !/\d/.test(nueva)) return 'Tiene que tener al menos una letra y un número';
  if (nueva === actual) return 'Tiene que ser distinta de la actual';
  return undefined;
}

interface Errores {
  actual?: string | undefined;
  nueva?: string | undefined;
  repetir?: string | undefined;
  general?: string | undefined;
}

/** Formulario para cambiar la contraseña. Lo usan la pantalla obligatoria del primer ingreso y Configuración. */
export function FormularioCambioPassword({ alTerminar, textoBoton = 'Cambiar contraseña' }: { alTerminar?: () => void; textoBoton?: string }) {
  const { cambiarPassword } = useAuth();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetir, setRepetir] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);

  async function enviar(e: FormEvent): Promise<void> {
    e.preventDefault();
    const nuevosErrores: Errores = {
      actual: actual ? undefined : 'Escribí tu contraseña actual',
      nueva: validarPasswordNueva(nueva, actual),
      repetir: repetir === nueva ? undefined : 'Las contraseñas no coinciden',
    };
    setErrores(nuevosErrores);
    if (nuevosErrores.actual || nuevosErrores.nueva || nuevosErrores.repetir) return;

    setEnviando(true);
    setListo(false);
    try {
      await cambiarPassword(actual, nueva);
      setActual('');
      setNueva('');
      setRepetir('');
      setListo(true);
      alTerminar?.();
    } catch (error) {
      if (error instanceof ErrorApi && error.codigo === 'PASSWORD_ACTUAL_INCORRECTA') {
        setErrores({ actual: 'La contraseña actual no es correcta' });
      } else if (error instanceof ErrorApi && error.codigo === 'DEMASIADOS_INTENTOS') {
        setErrores({ general: 'Hiciste demasiados intentos. Esperá unos minutos y volvé a probar.' });
      } else {
        setErrores({ general: error instanceof ErrorApi ? error.message : 'No se pudo cambiar la contraseña' });
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex flex-col gap-4">
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      {listo && <Alerta tipo="exito">Listo, cambiaste tu contraseña.</Alerta>}
      <CampoPassword etiqueta="Contraseña actual" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} error={errores.actual} />
      <CampoPassword
        etiqueta="Contraseña nueva"
        autoComplete="new-password"
        value={nueva}
        onChange={(e) => setNueva(e.target.value)}
        error={errores.nueva}
        ayuda="Mínimo 8 caracteres, con al menos una letra y un número."
      />
      <CampoPassword etiqueta="Repetí la contraseña nueva" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} error={errores.repetir} />
      <Boton type="submit" cargando={enviando} className="self-start">
        {textoBoton}
      </Boton>
    </form>
  );
}
