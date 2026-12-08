type Escucha = (...args: any[]) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Conexión Socket.IO de mentira: guarda a quién escucha y permite "emitir desde el servidor" en las pruebas. */
export class SocketFalso {
  escuchas = new Map<string, Escucha[]>();
  cerrado = false;
  reconexiones = 0;
  constructor(readonly opciones: unknown) {
    sockets.push(this);
  }
  on(evento: string, f: Escucha): this {
    this.escuchas.set(evento, [...(this.escuchas.get(evento) ?? []), f]);
    return this;
  }
  removeAllListeners(): this {
    this.escuchas.clear();
    return this;
  }
  connect(): this {
    this.reconexiones += 1;
    return this;
  }
  close(): this {
    this.cerrado = true;
    return this;
  }
  /** Simula que el servidor mandó un evento. */
  recibir(evento: string, ...datos: unknown[]): void {
    for (const f of this.escuchas.get(evento) ?? []) f(...datos);
  }
}

export const sockets: SocketFalso[] = [];
export const ultimoSocket = (): SocketFalso | undefined => sockets.at(-1);
