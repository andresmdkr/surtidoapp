import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { cerrarSiSinServicio, renovarSesion, tokenAccesoActual } from '../api/cliente';
import { CLAVES_POR_TIPO, type Notificacion } from '../api/notificaciones';

/**
 * Conexión en tiempo real con el servidor (Socket.IO). Cuando llega un aviso:
 * - se actualiza la campana,
 * - se vuelven a pedir los datos de las pantallas relacionadas (un pedido nuevo aparece solo en la bandeja),
 * - y se devuelve para mostrarlo un instante como aviso en pantalla.
 * El servidor corta la conexión cuando vence el token de acceso: acá se renueva la sesión y se vuelve a conectar.
 */
export function useTiempoReal(activo: boolean): { avisos: Notificacion[]; descartar: (id: number) => void } {
  const cliente = useQueryClient();
  const [avisos, setAvisos] = useState<Notificacion[]>([]);

  useEffect(() => {
    if (!activo) return;
    const socket = io({
      // Se evalúa en cada (re)conexión: siempre con el token más nuevo.
      auth: (entregar) => entregar({ token: tokenAccesoActual() ?? '' }),
      transports: ['websocket'],
    });

    const renovarYReconectar = (): void => {
      void renovarSesion().then((ok) => {
        if (ok) socket.connect();
        else cerrarSiSinServicio(); // el servicio se suspendió con la sesión abierta: se explica en el ingreso
      });
    };
    socket.on('notificacion', (n: Notificacion) => {
      void cliente.invalidateQueries({ queryKey: ['notificaciones'] });
      for (const clave of CLAVES_POR_TIPO[n.tipo] ?? []) void cliente.invalidateQueries({ queryKey: [clave] });
      setAvisos((previos) => [...previos.filter((a) => a.id !== n.id), n].slice(-3));
    });
    // El servidor cierra la conexión al vencer el token (no se reconecta sola) y rechaza tokens vencidos.
    socket.on('disconnect', (motivo) => {
      if (motivo === 'io server disconnect') renovarYReconectar();
    });
    socket.on('connect_error', (error) => {
      if (error.message === 'NO_AUTENTICADO') renovarYReconectar();
    });

    return () => {
      socket.removeAllListeners();
      socket.close();
    };
  }, [activo, cliente]);

  return { avisos, descartar: (id) => setAvisos((previos) => previos.filter((a) => a.id !== id)) };
}
