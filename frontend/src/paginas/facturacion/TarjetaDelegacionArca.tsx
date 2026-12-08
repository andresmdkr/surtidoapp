import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorApi } from '../../api/cliente';
import { verificarDelegacion, type DelegacionArca } from '../../api/facturas';
import { Alerta } from '../../componentes/Alerta';
import { Boton } from '../../componentes/Boton';
import { Insignia } from '../../componentes/Insignia';
import { formatearFecha } from '../../utilidades/formato';

interface Props {
  delegacion: DelegacionArca;
  puedeVerificar: boolean;
}

/**
 * Cómo conectar la facturación electrónica: la distribuidora no instala nada ni maneja certificados, solo le delega a
 * SurtidoAPP el servicio «Facturación electrónica» en ARCA con su clave fiscal. Después, esta tarjeta lo comprueba.
 */
export function TarjetaDelegacionArca({ delegacion, puedeVerificar }: Props) {
  const cliente = useQueryClient();
  const verificar = useMutation({
    mutationFn: verificarDelegacion,
    onSettled: () => cliente.invalidateQueries({ queryKey: ['facturacion'] }),
  });
  const proveedor = delegacion.proveedor;
  const resultado = verificar.data;

  return (
    <section aria-label="Delegación en ARCA" className="flex flex-col gap-3 rounded-tarjeta bg-suave-2 lg:border lg:border-linea lg:bg-transparent p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[15px] font-semibold">Conectar la facturación con ARCA</h2>
        {delegacion.verificadaEn ? <Insignia tono="exito">Conexión verificada el {formatearFecha(delegacion.verificadaEn)}</Insignia> : <Insignia tono="aviso">Sin verificar</Insignia>}
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-tinta-2">
        Para emitir facturas no necesitás certificados ni instalar nada: le delegás a SurtidoAPP el servicio de facturación electrónica desde tu cuenta de ARCA.
      </p>
      <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-tinta-2">
        <li>Ingresá a ARCA con tu CUIT y clave fiscal y abrí <strong>«Administrador de Relaciones de Clave Fiscal»</strong>.</li>
        <li>Elegí <strong>«Nueva relación»</strong>, buscá el servicio <strong>«Facturación Electrónica»</strong> (en el ambiente de pruebas se hace desde «WSASS») y, como representante, seleccioná{' '}
          {proveedor?.nombre ? <strong>{proveedor.nombre}</strong> : 'el computador fiscal de SurtidoAPP'}
          {proveedor?.cuit ? <> (CUIT <strong>{proveedor.cuit}</strong>)</> : null}.
        </li>
        <li>Si todavía no tenés un punto de venta para web services, creá uno en <strong>«Administración de puntos de venta y domicilios»</strong> (sistema «RECE para aplicativo y web services») y cargalo en «Datos del emisor».</li>
        <li>Volvé acá y tocá <strong>«Verificar conexión»</strong>.</li>
      </ol>
      {proveedor?.venceEn && <p className="m-0 text-[12px] text-apagado">El certificado de SurtidoAPP vence el {formatearFecha(proveedor.venceEn)}; lo renovamos nosotros, no tenés que hacer nada.</p>}

      {resultado && <Alerta tipo={resultado.ok ? 'exito' : 'error'}>{resultado.mensaje}</Alerta>}
      {verificar.isError && <Alerta tipo="error">{verificar.error instanceof ErrorApi ? verificar.error.message : 'No se pudo verificar la conexión. Intentá de nuevo.'}</Alerta>}

      {puedeVerificar && (
        <div>
          <Boton variante="secundario" cargando={verificar.isPending} onClick={() => verificar.mutate()}>
            Verificar conexión
          </Boton>
        </div>
      )}
    </section>
  );
}
