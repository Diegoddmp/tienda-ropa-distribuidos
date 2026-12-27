import { useCallback, useEffect, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import socket from '../../shared/api/socket';
import { enviarMensaje, listarMensajes, marcarMensajesLeidos } from './mensajesApi';

// El mismo mensaje puede llegar por la respuesta y por Socket.IO: se une por id.
const unir = (previos, nuevos) => [...new Map([...previos, ...nuevos].map((m) => [String(m.id), m])).values()]
  .sort((a, b) => Number(a.id) - Number(b.id));

const conLeidos = (mensajes, { autor, hasta_id: hasta }) => mensajes.map((m) => (
  m.autor === autor && !m.leido_en && Number(m.id) <= Number(hasta) ? { ...m, leido_en: new Date().toISOString() } : m
));

/**
 * Conversación de un cliente con la tienda, al día por Socket.IO.
 * `cliente`: id del cliente dueño de la conversación. `elegido`: lo mismo, pero solo cuando responde la tienda
 * (va en la URL de la API); para el propio cliente es undefined.
 */
export function useConversacion(cliente, elegido) {
  const [mensajes, setMensajes] = useState([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => listarMensajes(elegido)
    .then((datos) => { setMensajes(datos); setError(''); })
    .catch((err) => setError(publicErrorMessage(err, 'No pudimos cargar los mensajes.'))), [elegido]);

  useEffect(() => {
    if (!cliente) return undefined;
    const esta = (datos) => Number(datos?.cliente_id) === Number(cliente);
    const oyentes = [
      ['chat:message', (datos) => { if (esta(datos)) setMensajes((previos) => unir(previos, datos.mensajes)); }],
      ['chat:read', (datos) => { if (esta(datos)) setMensajes((previos) => conLeidos(previos, datos)); }],
      ['connect', cargar], // al reconectar se recupera lo que llegó sin conexión
    ];
    oyentes.forEach(([evento, oyente]) => socket.on(evento, oyente));
    Promise.resolve().then(cargar);
    if (!socket.connected) socket.connect();
    return () => oyentes.forEach(([evento, oyente]) => socket.off(evento, oyente));
  }, [cliente, cargar]);

  // Devuelve true si se envió, para vaciar el campo solo en ese caso.
  const enviar = async (texto) => {
    setEnviando(true);
    setError('');
    try {
      const nuevos = await enviarMensaje(texto, elegido);
      setMensajes((previos) => unir(previos, nuevos));
      return true;
    } catch (err) {
      setError(publicErrorMessage(err, 'No pudimos enviar tu mensaje.'));
      return false;
    } finally {
      setEnviando(false);
    }
  };

  // Si falla no se muestra nada: se vuelve a intentar con el próximo mensaje.
  const marcarLeidos = useCallback((hastaId) => { marcarMensajesLeidos(hastaId, elegido).catch(() => {}); }, [elegido]);

  return { mensajes, error, enviando, enviar, marcarLeidos };
}
