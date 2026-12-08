import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { pedirEnlaceDeRecuperacion } from '../api/auth';
import { ErrorApi } from '../api/cliente';
import { Alerta } from '../componentes/Alerta';
import { Boton } from '../componentes/Boton';
import { Campo } from '../componentes/Campo';
import { PlantillaAcceso } from './PlantillaAcceso';

export function OlvidePassword() {
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!email.trim()) {
      setError('Escribí tu email.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await pedirEnlaceDeRecuperacion(email.trim());
      setEnviado(true);
    } catch (falla) {
      setError(
        falla instanceof ErrorApi && falla.codigo === 'DEMASIADOS_INTENTOS'
          ? 'Hiciste demasiados pedidos. Esperá un rato y volvé a probar.'
          : falla instanceof ErrorApi
            ? falla.message
            : 'No se pudo enviar el pedido. Intentá de nuevo.',
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <PlantillaAcceso
      titulo="Recuperá tu contraseña"
      descripcion="Te mandamos un enlace por email para crear una contraseña nueva."
      pie={<Link to="/login">Volver a ingresar</Link>}
    >
      {enviado ? (
        <Alerta tipo="exito">Si el email está registrado, te enviamos un enlace para crear una contraseña nueva. Revisá también la carpeta de spam. El enlace vence en 1 hora.</Alerta>
      ) : (
        <form onSubmit={(e) => void enviar(e)} noValidate className="flex flex-col gap-4">
          {error && <Alerta tipo="error">{error}</Alerta>}
          <Campo etiqueta="Email" type="email" autoComplete="email" inputMode="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          <Boton type="submit" cargando={enviando} anchoCompleto>
            Enviar enlace
          </Boton>
        </form>
      )}
    </PlantillaAcceso>
  );
}
