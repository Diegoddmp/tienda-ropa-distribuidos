import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

// La ventana de mensajes se abre con ?chat= en la URL: así un aviso de la campana o un botón
// cualquiera la abren en la página donde se está, y «atrás» la cierra.
// Valores: 'tienda' (el cliente con la tienda), 'lista' (la tienda, sin elegir) o el id de un cliente.
export function useVentanaMensajes() {
  const [parametros, setParametros] = useSearchParams();
  const chat = parametros.get('chat');
  const cambiar = useCallback((valor) => setParametros((previos) => {
    const nuevos = new URLSearchParams(previos);
    if (valor) nuevos.set('chat', String(valor)); else nuevos.delete('chat');
    return nuevos;
  }, { replace: Boolean(chat) }), [setParametros, chat]);
  return { chat, abrir: cambiar, cerrar: useCallback(() => cambiar(null), [cambiar]) };
}

// Enlace (sin navegar fuera de la página) que abre la ventana.
export const enlaceMensajes = ({ pathname, search }, valor) => {
  const parametros = new URLSearchParams(search);
  parametros.set('chat', String(valor));
  return `${pathname}?${parametros}`;
};
