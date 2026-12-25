import { useEffect } from 'react';
import socket from '../../shared/api/socket';

// Escucha eventos del pedido y vuelve a cargar al reconectar, para no perder lo que pasó sin conexión.
export function useEnVivo(pedidoId, manejadores, cargar) {
  useEffect(() => {
    const oyentes = Object.entries(manejadores).map(([evento, manejar]) => [
      evento, (datos) => { if (Number(datos?.pedido_id ?? datos?.id) === Number(pedidoId)) manejar(datos); },
    ]);
    oyentes.push(['connect', cargar]);
    oyentes.forEach(([evento, oyente]) => socket.on(evento, oyente));
    Promise.resolve().then(cargar);
    if (!socket.connected) socket.connect();
    return () => oyentes.forEach(([evento, oyente]) => socket.off(evento, oyente));
  }, [pedidoId, manejadores, cargar]);
}
