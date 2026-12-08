import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorApi } from '../api/cliente';
import { useAuth } from '../auth/ContextoAuth';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { Campo, CampoPassword } from '../componentes/Campo';
import { PlantillaAcceso } from './PlantillaAcceso';

export function Login() {
  const { iniciarSesion, aviso } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Escribí tu email y tu contraseña.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      // Si sale bien, `SoloAnonimos` detecta la sesión y redirige a donde corresponda.
      await iniciarSesion(email.trim(), password);
    } catch (falla) {
      if (falla instanceof ErrorApi && falla.codigo === 'DEMASIADOS_INTENTOS') {
        setError('Hiciste demasiados intentos. Esperá unos minutos y volvé a probar.');
      } else if (falla instanceof ErrorApi && falla.codigo === 'CREDENCIALES_INVALIDAS') {
        setError('El email o la contraseña no son correctos.');
      } else {
        setError(falla instanceof ErrorApi ? falla.message : 'No se pudo iniciar sesión. Intentá de nuevo.');
      }
      setEnviando(false);
    }
  }

  return (
    <PlantillaAcceso
      titulo="Ingresá a tu cuenta"
      descripcion="Usá el email con el que te dio de alta la distribuidora."
      pie={<Link to="/olvide-password">¿Olvidaste tu contraseña?</Link>}
    >
      <form onSubmit={(e) => void enviar(e)} noValidate className="flex flex-col gap-4">
        {aviso && !error && <Alerta tipo="aviso">{aviso}</Alerta>}
        {error && <Alerta tipo="error">{error}</Alerta>}
        <Campo etiqueta="Email" type="email" name="email" autoComplete="username" inputMode="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <CampoPassword etiqueta="Contraseña" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Boton type="submit" cargando={enviando} anchoCompleto className="mt-1">
          Ingresar
        </Boton>
      </form>
    </PlantillaAcceso>
  );
}
