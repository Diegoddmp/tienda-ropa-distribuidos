// Chat flotante del cliente con la tienda, abierto las 24 horas.
import { useAuth } from '../auth/AuthContext';
import ChatFlotante, { CabeceraChat } from './ChatFlotante';
import Conversacion from './Conversacion';
import { useConversacion } from './useConversacion';
import { useVentanaMensajes } from './useVentanaMensajes';
import './Mensajes.css';

export default function MensajesCliente({ conBolsa }) {
  const { usuario } = useAuth();
  const { chat, abrir, cerrar } = useVentanaMensajes();
  // Se carga aunque el panel esté cerrado: así el botón sabe cuántos mensajes faltan por leer.
  const conversacion = useConversacion(usuario.id);
  const sinLeer = conversacion.mensajes.filter((m) => m.autor === 'tienda' && !m.leido_en).length;

  return (
    <ChatFlotante abierta={chat === 'tienda'} alAbrir={() => abrir('tienda')} alCerrar={cerrar} sinLeer={sinLeer} conBolsa={conBolsa}>
      <CabeceraChat nombre="Tienda Lunaria" detalle="Te responde una persona de la tienda" alCerrar={cerrar} />
      <Conversacion conversacion={conversacion} propio="cliente" otro="Tienda Lunaria"
        vacio="¿Dudas con una talla, tu pedido o la entrega? Escríbenos a cualquier hora: el mensaje llega a la tienda al instante." />
    </ChatFlotante>
  );
}
