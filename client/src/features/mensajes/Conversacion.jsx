import { Fragment, useEffect, useRef, useState } from 'react';
import { useVisible } from '../delivery/useVisible';

const hora = (fecha) => new Date(fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function dia(fecha) {
  const d = new Date(fecha);
  const hoy = new Date();
  const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
  if (d.toDateString() === hoy.toDateString()) return 'Hoy';
  if (d.toDateString() === ayer.toDateString()) return 'Ayer';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

// ✓ enviado, ✓✓ visto (como en WhatsApp).
export const Marca = ({ leido }) => (
  <span className={`chat-marca ${leido ? 'is-visto' : ''}`} aria-label={leido ? 'Visto' : 'Enviado'}>{leido ? '✓✓' : '✓'}</span>
);

// Conversación entre un cliente y la tienda. Nadie responde de forma automática y no hay frases
// predefinidas: cada uno escribe su mensaje. `propio`: 'cliente' o 'tienda'; sus mensajes van a la derecha.
export default function Conversacion({ conversacion, propio, otro, vacio }) {
  const { mensajes, error, enviando, enviar, marcarLeidos } = conversacion;
  const [texto, setTexto] = useState('');
  const lista = useRef(null);
  const campo = useRef(null);
  const visible = useVisible(lista);
  const sinLeer = mensajes.findLast((m) => m.autor !== propio && !m.leido_en)?.id;

  useEffect(() => { lista.current.scrollTop = lista.current.scrollHeight; }, [mensajes]);
  useEffect(() => { if (visible && sinLeer) marcarLeidos(sinLeer); }, [visible, sinLeer, marcarLeidos]);
  useEffect(() => { campo.current?.focus(); }, []);

  const mandar = async (event) => {
    event?.preventDefault();
    if (texto.trim() && !enviando && await enviar(texto.trim())) setTexto('');
  };

  // Enter envía; Shift+Enter hace un salto de línea.
  const alTeclear = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); mandar(); }
  };

  return (
    <div className="chat-conversacion">
      <div className="chat-lista" ref={lista} role="log" aria-live="polite" tabIndex={0} aria-label={`Mensajes con ${otro}`}>
        {mensajes.length === 0 && <p className="chat-vacio">{vacio}</p>}
        {mensajes.map((m, i) => {
          const propioMensaje = m.autor === propio;
          const nuevoDia = i === 0 || dia(mensajes[i - 1].creado_en) !== dia(m.creado_en);
          return (
            <Fragment key={m.id}>
              {nuevoDia && <p className="chat-dia"><span>{dia(m.creado_en)}</span></p>}
              <div className={`chat-burbuja ${propioMensaje ? 'is-propia' : ''}`}>
                <span className="chat-burbuja__autor">{propioMensaje ? 'Tú' : otro}</span>
                <p>{m.texto}</p>
                <span className="chat-burbuja__pie">{hora(m.creado_en)}{propioMensaje && <Marca leido={Boolean(m.leido_en)} />}</span>
              </div>
            </Fragment>
          );
        })}
      </div>
      {error && <p className="chat-error" role="alert">{error}</p>}
      <form className="chat-form" onSubmit={mandar}>
        <textarea ref={campo} rows={1} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={alTeclear}
          maxLength={500} placeholder="Escribe un mensaje" aria-label="Mensaje" />
        <button type="submit" disabled={enviando || !texto.trim()} aria-label="Enviar mensaje">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12 2-12 2z" /></svg>
        </button>
      </form>
    </div>
  );
}
