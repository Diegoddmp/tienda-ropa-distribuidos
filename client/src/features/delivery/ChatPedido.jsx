import { useEffect, useRef, useState } from 'react';
import { useChat } from './useChat';
import { useVisible } from './useVisible';
import './Entrega.css';

const RAPIDOS = ['¿Dónde está mi pedido?', 'No estoy en casa', 'Voy a demorar en salir', 'Tengo una emergencia'];
const hora = (fecha) => new Date(fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Conversación entre el cliente y la tienda; nadie responde de forma automática.
// `propio`: autor que corresponde a quien mira ('cliente' o 'tienda'); sus mensajes van a la derecha.
export default function ChatPedido({ pedidoId, propio, otro, abierto }) {
  const { mensajes, error, enviando, enviar, marcarLeidos } = useChat(pedidoId);
  const [texto, setTexto] = useState('');
  const lista = useRef(null);
  const visible = useVisible(lista);
  const sinLeer = mensajes.findLast((m) => m.autor !== propio && !m.leido_en)?.id;
  const ultimo = mensajes.at(-1);

  useEffect(() => { lista.current.scrollTop = lista.current.scrollHeight; }, [mensajes]);
  useEffect(() => { if (visible && sinLeer) marcarLeidos(sinLeer); }, [visible, sinLeer, marcarLeidos]);

  const mandar = async (event) => {
    event.preventDefault();
    if (texto.trim() && await enviar(texto.trim())) setTexto('');
  };

  return (
    <section className="chat-pedido" aria-labelledby="chat-titulo">
      <h2 id="chat-titulo">Chat con {otro}</h2>
      <div className="chat-lista" ref={lista} role="log" aria-live="polite" tabIndex={0} aria-label="Mensajes">
        {mensajes.length === 0 && <p className="chat-vacio">{!abierto ? 'No hubo mensajes en este pedido.' : propio === 'cliente' ? 'Escríbenos si necesitas algo con tu entrega. Te responde una persona de la tienda.' : 'Todavía no hay mensajes. Puedes escribir primero.'}</p>}
        {mensajes.map((m) => (
          <div key={m.id} className={`chat-mensaje ${m.autor === propio ? 'is-propio' : ''}`}>
            <span>{m.autor === propio ? 'Tú' : otro} · {hora(m.creado_en)}</span>
            <p>{m.texto}</p>
          </div>
        ))}
        {ultimo?.autor === propio && <p className="chat-visto">{ultimo.leido_en ? 'Visto' : 'Enviado'}</p>}
      </div>
      {error && <p className="entrega-error" role="alert">{error}</p>}
      {abierto ? (
        <>
          {propio === 'cliente' && (
            <div className="chat-rapidos">
              {RAPIDOS.map((frase) => <button key={frase} type="button" disabled={enviando} onClick={() => enviar(frase)}>{frase}</button>)}
            </div>
          )}
          <form className="chat-form" onSubmit={mandar}>
            <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} placeholder="Escribe un mensaje" aria-label="Mensaje" />
            <button type="submit" className="fashion-btn-primary" disabled={enviando || !texto.trim()}>Enviar</button>
          </form>
        </>
      ) : <p className="chat-vacio">El pedido terminó y el chat está cerrado.</p>}
    </section>
  );
}
