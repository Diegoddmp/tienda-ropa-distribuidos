import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAvisos } from './useAvisos';
import { enlaceMensajes } from '../mensajes/useVentanaMensajes';
import './CampanaAvisos.css';

const rutaPedido = (aviso) => `/seguimiento/${aviso.pedido_id}`;
// Los mensajes se abren en una ventana sobre la página donde se está (?chat=).
const chatDelCliente = (aviso, lugar) => enlaceMensajes(lugar, aviso.cliente_id ?? 'lista');
const chatConLaTienda = (_aviso, lugar) => enlaceMensajes(lugar, 'tienda');
const valorChat = (aviso) => (aviso.tipo === 'mensaje_tienda' ? 'tienda' : String(aviso.cliente_id ?? 'lista'));

// A dónde lleva cada tipo de aviso. Uno nuevo = una entrada.
const TIPOS = {
  pedido_nuevo: { ruta: () => '/admin/preparacion', accion: 'Preparar' },
  por_aprobar: { ruta: (aviso) => `/admin/repartos?pedido=${aviso.pedido_id}`, accion: 'Elegir repartidor' },
  repartidor_libre: { ruta: () => '/admin/repartos', accion: 'Ver repartos' },
  stock_bajo: { ruta: () => '/admin/stock', accion: 'Reponer' },
  agotado: { ruta: () => '/admin/stock', accion: 'Reponer' },
  mensaje_pedido: { ruta: chatDelCliente, accion: 'Responder', chat: true },
  emergencia: { ruta: chatDelCliente, accion: 'Responder', chat: true },
  mensaje_tienda: { ruta: chatConLaTienda, accion: 'Responder', chat: true },
};
const POR_DEFECTO = { ruta: (aviso) => (aviso.pedido_id ? rutaPedido(aviso) : '/'), accion: 'Ver mapa' };

// El servidor escribe «Título: detalle».
function partes(mensaje) {
  const corte = mensaje.indexOf(': ');
  return corte > 0 ? [mensaje.slice(0, corte), mensaje.slice(corte + 2)] : ['Tu pedido', mensaje];
}

function Aviso({ aviso, alAbrir, children }) {
  const lugar = useLocation();
  const { ruta, accion } = TIPOS[aviso.tipo] ?? POR_DEFECTO;
  const [titulo, detalle] = partes(aviso.mensaje);
  return (
    <div className={`avisos-item is-${aviso.tipo}`}>
      <strong>{titulo}</strong>
      <p>{detalle}</p>
      <div className="avisos-item__pie">
        <time dateTime={aviso.creado_en}>{new Date(aviso.creado_en).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time>
        <Link to={ruta(aviso, lugar)} onClick={alAbrir}>{accion}</Link>
      </div>
      {children}
    </div>
  );
}

// Campana del layout: cada usuario ve sus avisos y el administrador, además, los de la tienda.
export default function CampanaAvisos({ vacio }) {
  const { avisos, sinLeer, emergentes, error, marcarLeidos, cerrarEmergente } = useAvisos();
  const [abierta, setAbierta] = useState(false);
  const contenedor = useRef(null);
  const { search } = useLocation();
  // Con esa conversación abierta, el mensaje ya se ve ahí.
  const chatAbierto = new URLSearchParams(search).get('chat');
  const visibles = emergentes.filter((aviso) => !(TIPOS[aviso.tipo]?.chat && valorChat(aviso) === chatAbierto));

  useEffect(() => {
    if (!abierta) return undefined;
    const cerrar = (event) => {
      if (event.key === 'Escape' || (event.type === 'pointerdown' && !contenedor.current?.contains(event.target))) setAbierta(false);
    };
    document.addEventListener('keydown', cerrar);
    document.addEventListener('pointerdown', cerrar);
    return () => {
      document.removeEventListener('keydown', cerrar);
      document.removeEventListener('pointerdown', cerrar);
    };
  }, [abierta]);

  const alternar = () => {
    if (!abierta) marcarLeidos();
    setAbierta(!abierta);
  };

  return (
    <div className="avisos" ref={contenedor}>
      <button type="button" className="avisos-campana" onClick={alternar} aria-expanded={abierta}
        aria-label={sinLeer ? `Avisos, ${sinLeer} sin leer` : 'Avisos'}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" /><path d="M10 21h4" strokeLinecap="round" />
        </svg>
        {sinLeer > 0 && <span className="avisos-contador">{sinLeer > 99 ? '99+' : sinLeer}</span>}
      </button>

      {abierta && (
        <section className="avisos-panel" aria-label="Avisos de la tienda">
          <h2>Avisos</h2>
          {error && <p className="avisos-vacio" role="alert">{error}</p>}
          {!error && avisos.length === 0 && <p className="avisos-vacio">{vacio}</p>}
          {avisos.map((aviso) => <Aviso key={aviso.id} aviso={aviso} alAbrir={() => setAbierta(false)} />)}
        </section>
      )}

      <div className="avisos-emergentes" role="status" aria-live="polite">
        {!abierta && visibles.map((aviso) => (
          <Aviso key={aviso.id} aviso={aviso} alAbrir={() => cerrarEmergente(aviso.id)}>
            <button type="button" className="avisos-cerrar" onClick={() => cerrarEmergente(aviso.id)} aria-label="Cerrar aviso">×</button>
          </Aviso>
        ))}
      </div>
    </div>
  );
}
