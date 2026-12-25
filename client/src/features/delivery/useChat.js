import { useCallback, useMemo, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import { enviarMensaje, listarMensajes } from './deliveryApi';
import { useEnVivo } from './useEnVivo';

// El mismo mensaje puede llegar por la respuesta y por Socket.IO: se une por id.
const unir = (previos, nuevos) => [...new Map([...previos, ...nuevos].map((m) => [String(m.id), m])).values()]
  .sort((a, b) => Number(a.id) - Number(b.id));

export function useChat(pedidoId) {
  const [mensajes, setMensajes] = useState([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => listarMensajes(pedidoId)
    .then((datos) => { setMensajes((previos) => unir(previos, datos)); setError(''); })
    .catch((err) => setError(publicErrorMessage(err, 'No pudimos cargar el chat.'))), [pedidoId]);

  useEnVivo(pedidoId, useMemo(() => ({
    'order:message': (datos) => setMensajes((previos) => unir(previos, datos.mensajes)),
  }), []), cargar);

  // Devuelve true si se envió, para vaciar el campo solo en ese caso.
  const enviar = async (texto) => {
    setEnviando(true);
    setError('');
    try {
      const nuevos = await enviarMensaje(pedidoId, texto);
      setMensajes((previos) => unir(previos, nuevos));
      return true;
    } catch (err) {
      setError(publicErrorMessage(err, 'No pudimos enviar tu mensaje.'));
      return false;
    } finally {
      setEnviando(false);
    }
  };

  return { mensajes, error, enviando, enviar };
}
