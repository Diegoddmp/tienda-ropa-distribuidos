import { useCallback, useMemo, useRef, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import { obtenerEntrega } from './deliveryApi';
import { useEnVivo } from './useEnVivo';

export function useEntrega(pedidoId) {
  const [entrega, setEntrega] = useState(null);
  const [error, setError] = useState('');
  const secuencia = useRef(0);

  const guardar = useCallback((datos) => {
    ++secuencia.current; // Descarta consultas anteriores que aún no responden.
    setEntrega({ ...datos, recibidaEn: performance.now() });
    setError('');
  }, []);

  const cargar = useCallback(() => {
    const actual = ++secuencia.current;
    return obtenerEntrega(pedidoId)
      .then((datos) => { if (actual === secuencia.current) guardar(datos); })
      .catch((err) => { if (actual === secuencia.current) setError(publicErrorMessage(err, 'No pudimos cargar el mapa de tu entrega.')); });
  }, [pedidoId, guardar]);

  useEnVivo(pedidoId, useMemo(() => ({ 'delivery:update': cargar, 'order:status': cargar }), [cargar]), cargar);
  return { entrega, error, cargar, guardar };
}
