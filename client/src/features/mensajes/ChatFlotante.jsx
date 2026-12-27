import { useEffect, useRef } from 'react';

// Chat flotante tipo WhatsApp: un botón en la esquina (como la bolsa) que abre un panel acoplado.
// No es modal: se puede seguir viendo la página. Esc lo cierra.
export default function ChatFlotante({ abierta, alAbrir, alCerrar, sinLeer, conBolsa = false, children }) {
  const panel = useRef(null);

  useEffect(() => {
    if (!abierta) return undefined;
    const cerrar = (event) => { if (event.key === 'Escape') alCerrar(); };
    document.addEventListener('keydown', cerrar);
    return () => document.removeEventListener('keydown', cerrar);
  }, [abierta, alCerrar]);

  if (!abierta) {
    return (
      <button type="button" className={`chat-flotante ${conBolsa ? 'is-con-bolsa' : ''}`} onClick={alAbrir} aria-haspopup="dialog"
        aria-label={sinLeer ? `Abrir mensajes, ${sinLeer} sin leer` : 'Abrir mensajes'}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5c-4.7 0-8.5 3.4-8.5 7.6 0 2.2 1 4.1 2.7 5.5L5.5 20l3.9-1.7c.8.2 1.7.3 2.6.3 4.7 0 8.5-3.4 8.5-7.5S16.7 3.5 12 3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M8.5 10h7M8.5 13h4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span className="chat-flotante__texto">Mensajes</span>
        {sinLeer > 0 && <b className="chat-flotante__cuenta">{sinLeer > 99 ? '99+' : sinLeer}</b>}
      </button>
    );
  }

  return (
    <section ref={panel} className="chat-panel" role="dialog" aria-label="Mensajes">
      {children}
    </section>
  );
}

// Cabecera verde-ciruela del panel: atrás (opcional), avatar, nombre, detalle y cerrar.
export function CabeceraChat({ nombre, detalle, alVolver, alCerrar }) {
  return (
    <header className="chat-panel__cabecera">
      {alVolver && <button type="button" className="chat-panel__icono" onClick={alVolver} aria-label="Volver a los chats">←</button>}
      {nombre && <Avatar nombre={nombre} />}
      <div className="chat-panel__titulo">
        <strong>{nombre ?? 'Chats'}</strong>
        {detalle && <span>{detalle}</span>}
      </div>
      <button type="button" className="chat-panel__icono" onClick={alCerrar} aria-label="Cerrar mensajes">×</button>
    </header>
  );
}

const COLORES = ['#9d2951', '#5b4a8b', '#2f7a6d', '#b0612a', '#3d6aa2', '#7a3e74'];

export function Avatar({ nombre }) {
  const iniciales = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  const color = COLORES[[...nombre].reduce((suma, letra) => suma + letra.charCodeAt(0), 0) % COLORES.length];
  return <span className="chat-avatar" style={{ background: color }} aria-hidden="true">{iniciales || '?'}</span>;
}
