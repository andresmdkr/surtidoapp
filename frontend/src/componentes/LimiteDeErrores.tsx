import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Estado {
  fallo: boolean;
}

/** Si algo se rompe al dibujar la pantalla, muestra un mensaje en lugar de dejar la página en blanco. */
export class LimiteDeErrores extends Component<{ children: ReactNode }, Estado> {
  override state: Estado = { fallo: false };

  static getDerivedStateFromError(): Estado {
    return { fallo: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Error en la interfaz:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.fallo) return this.props.children;
    return (
      <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-fondo px-4 text-center">
        <h1 className="m-0 font-serif text-[26px] font-medium">Algo salió mal</h1>
        <p className="m-0 max-w-sm text-[13.5px] text-tinta-3">Ocurrió un error inesperado. Probá recargar la página; si sigue pasando, avisanos.</p>
        <button type="button" onClick={() => window.location.reload()} className="h-10 rounded-chico bg-oscuro px-4 text-[13px] font-semibold text-white hover:bg-oscuro-hover">
          Recargar
        </button>
      </div>
    );
  }
}
