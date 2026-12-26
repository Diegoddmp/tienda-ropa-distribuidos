// Panel de repartos en vivo: se vuelve a consultar cuando algo cambia o al reconectar.
import { useCallback, useEffect, useRef, useState } from 'react';
import socket from '../../../shared/api/socket';
import { publicErrorMessage } from '../../../shared/api/apiError';
import { obtenerRepartos } from './repartosApi';

const EVENTOS = ['connect', 'order:new', 'dispatch:update', 'order:status'];

export function useRepartos() {
  const [panel, setPanel] = useState(null);
  const [error, setError] = useState('');
  const secuencia = useRef(0);

  const guardar = useCallback((datos) => {
    ++secuencia.current; // Descarta consultas anteriores que aún no responden.
    setPanel({ ...datos, recibidaEn: performance.now() });
    setError('');
  }, []);

  const cargar = useCallback(() => {
    const actual = ++secuencia.current;
    return obtenerRepartos()
      .then((datos) => { if (actual === secuencia.current) guardar(datos); })
      .catch((err) => { if (actual === secuencia.current) setError(publicErrorMessage(err, 'No se pudieron cargar los repartos.')); });
  }, [guardar]);

  useEffect(() => {
    EVENTOS.forEach((evento) => socket.on(evento, cargar));
    Promise.resolve().then(cargar);
    return () => EVENTOS.forEach((evento) => socket.off(evento, cargar));
  }, [cargar]);

  return { panel, error, cargar, guardar };
}
