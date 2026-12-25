import { useEffect, useRef, useState } from 'react';
import { useChat } from './useChat';

const RAPIDOS = ['¿Dónde está mi pedido?', 'Quiero cambiar la ubicación', 'Voy a demorar en salir', 'Tengo una emergencia'];

// `propio`: autor que corresponde a quien mira ('cliente' o 'tienda'); sus mensajes van a la derecha.
export default function ChatPedido({ pedidoId, repartidor, propio, abierto }) {
  const { mensajes, error, enviando, enviar } = useChat(pedidoId);
  const [texto, setTexto] = useState('');
  const lista = useRef(null);
  const nombres = { cliente: 'Cliente', tienda: 'Tienda Lunaria', repartidor: `${repartidor} · respuesta automática` };

  useEffect(() => { lista.current.scrollTop = lista.current.scrollHeight; }, [mensajes]);

  const mandar = async (event) => {
    event.preventDefault();
    if (texto.trim() && await enviar(texto.trim())) setTexto('');
  };

  return (
    <section className="chat-pedido" aria-labelledby="chat-titulo">
      <h2 id="chat-titulo">Chat del pedido</h2>
      <div className="chat-lista" ref={lista} role="log" aria-live="polite" tabIndex={0} aria-label="Mensajes">
        {mensajes.length === 0 && <p className="chat-vacio">{abierto ? 'Escribe si necesitas algo con tu entrega.' : 'No hubo mensajes en este pedido.'}</p>}
        {mensajes.map((m) => (
          <div key={m.id} className={`chat-mensaje ${m.autor === propio ? 'is-propio' : ''}`}>
            <span>{m.autor === propio ? 'Tú' : nombres[m.autor]} · {new Date(m.creado_en).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <p>{m.texto}</p>
          </div>
        ))}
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
