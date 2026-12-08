import { useAuth } from '../auth/ContextoAuth';
import { Boton } from '../componentes/Boton';
import { FormularioCambioPassword } from './FormularioCambioPassword';
import { PlantillaAcceso } from './PlantillaAcceso';

/** Primer ingreso (o contraseña restablecida por el administrador): hay que elegir una contraseña propia. */
export function CambiarPasswordObligatorio() {
  const { cerrarSesion } = useAuth();
  return (
    <PlantillaAcceso
      titulo="Elegí tu contraseña"
      descripcion="Estás usando una contraseña temporal. Por seguridad, creá una propia para continuar."
      pie={
        <Boton variante="fantasma" onClick={() => void cerrarSesion()}>
          Salir
        </Boton>
      }
    >
      <FormularioCambioPassword textoBoton="Guardar y continuar" />
    </PlantillaAcceso>
  );
}
