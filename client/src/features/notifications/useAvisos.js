// Avisos guardados en el servidor más los que llegan en vivo. Al reconectar se vuelven a consultar,
// así no se pierde lo que ocurrió sin conexión.
import { useCallback, useEffect, useState } from 'react';
import socket from '../../shared/api/socket';
import { listarAvisos, marcarAvisosLeidos } from './avisosApi';

const DURACION_EMERGENTE_MS = 8000;
const ERROR_CARGA = 'No se pudieron actualizar los avisos.';

export function useAvisos() {
  const [avisos, setAvisos] = useState([]);
  const [sinLeer, setSinLeer] = useState(0);
  const [emergentes, setEmergentes] = useState([]);
  const [error, setError] = useState('');

  const cargar = useCallback(() => listarAvisos().then((datos) => {
    setAvisos(datos.avisos);
    setSinLeer(datos.sin_leer);
    setError('');
  }).catch(() => setError(ERROR_CARGA)), []);

  useEffect(() => {
    const temporizadores = new Set();
    const alLlegar = (nuevos) => {
      if (!Array.isArray(nuevos)) return;
      cargar();
      setEmergentes((previos) => [...nuevos, ...previos].slice(0, 4));
      const ids = new Set(nuevos.map((a) => a.id));
      const temporizador = setTimeout(() => {
        temporizadores.delete(temporizador);
        setEmergentes((previos) => previos.filter((a) => !ids.has(a.id)));
      }, DURACION_EMERGENTE_MS);
      temporizadores.add(temporizador);
    };
    Promise.resolve().then(cargar);
    socket.on('connect', cargar);
    socket.on('notice:new', alLlegar);
    socket.on('order:read', cargar); // Leer un chat también marca sus avisos.
    if (!socket.connected) socket.connect();
    return () => {
      temporizadores.forEach(clearTimeout);
      socket.off('connect', cargar);
      socket.off('notice:new', alLlegar);
      socket.off('order:read', cargar);
    };
  }, [cargar]);

  const marcarLeidos = () => {
    setEmergentes([]);
    if (!sinLeer || !avisos.length) return;
    marcarAvisosLeidos(avisos[0].id).then((datos) => setSinLeer(datos.sin_leer)).catch(() => setError(ERROR_CARGA));
  };
  const cerrarEmergente = (id) => setEmergentes((previos) => previos.filter((a) => a.id !== id));

  return { avisos, sinLeer, emergentes, error, marcarLeidos, cerrarEmergente };
}
