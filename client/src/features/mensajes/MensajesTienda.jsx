// Chat flotante del panel, tipo WhatsApp: la lista de chats con los clientes y la conversación elegida.
// Se cambia de cliente con un clic y se puede empezar un chat nuevo con cualquier cliente.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { PERMISOS } from '../auth/permisos';
import { listarUsuarios } from '../admin/usuarios/usuariosApi';
import ChatFlotante, { Avatar, CabeceraChat } from './ChatFlotante';
import Conversacion, { Marca } from './Conversacion';
import { useConversacion } from './useConversacion';
import { useVentanaMensajes } from './useVentanaMensajes';
import './Mensajes.css';

const ESTADOS = { pendiente: 'por preparar', preparando: 'preparado', enviado: 'en camino', entregado: 'entregado', cancelado: 'cancelado' };

function cuando(fecha) {
  const d = new Date(fecha);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
  return d.toDateString() === ayer.toDateString() ? 'Ayer' : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

const normal = (texto) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Clientes con quienes se puede empezar un chat: los que compraron y, con permiso, todas las cuentas de cliente.
function useClientes(activo, pedidos) {
  const { puede } = useAuth();
  const [cuentas, setCuentas] = useState([]);
  const verCuentas = activo && puede(PERMISOS.USUARIOS_GESTIONAR);
  useEffect(() => {
    if (!verCuentas) return undefined;
    const control = new AbortController();
    listarUsuarios({ rol: 'cliente', activo: 'true' }, control.signal).then((datos) => setCuentas(datos.usuarios ?? [])).catch(() => {});
    return () => control.abort();
  }, [verCuentas]);
  return useMemo(() => {
    const porId = new Map();
    for (const p of pedidos) if (p.usuario_id) porId.set(String(p.usuario_id), { id: String(p.usuario_id), nombre: p.nombre_cliente });
    for (const c of cuentas) porId.set(String(c.id), { id: String(c.id), nombre: c.nombre, correo: c.correo });
    return [...porId.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [pedidos, cuentas]);
}

function ChatConCliente({ clienteId, nombre, pedidos, alVolver, alCerrar }) {
  const conversacion = useConversacion(clienteId, clienteId);
  const activos = pedidos.filter((p) => !['entregado', 'cancelado'].includes(p.estado)).slice(0, 3);
  const detalle = activos.length
    ? <>Pedidos: {activos.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/admin/pedidos/${p.id}`}>#{p.id}</Link> {ESTADOS[p.estado] ?? p.estado}</span>)}</>
    : 'Sin pedidos en curso';
  return (
    <>
      <CabeceraChat nombre={nombre} detalle={detalle} alVolver={alVolver} alCerrar={alCerrar} />
      <Conversacion conversacion={conversacion} propio="tienda" otro={nombre} vacio="Todavía no hay mensajes. Escribe el primero." />
    </>
  );
}

export default function MensajesTienda({ conversaciones, pedidos }) {
  const { chat, abrir, cerrar } = useVentanaMensajes();
  const [buscar, setBuscar] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const elegido = /^\d+$/.test(chat ?? '') ? chat : null;
  const abierta = chat === 'lista' || Boolean(elegido);
  const clientes = useClientes(abierta, pedidos);
  const sinLeer = conversaciones.reduce((total, c) => total + (c.sin_leer || 0), 0);
  const pedidosDe = (id) => pedidos.filter((p) => String(p.usuario_id) === String(id));
  const nombreDe = (id) => conversaciones.find((c) => String(c.usuario_id) === String(id))?.nombre_cliente
    ?? clientes.find((c) => c.id === String(id))?.nombre ?? `Cliente ${id}`;
  const coincide = (nombre) => normal(nombre ?? '').includes(normal(buscar.trim()));
  const conChat = new Set(conversaciones.map((c) => String(c.usuario_id)));
  const elegir = (id) => { setNuevo(false); setBuscar(''); abrir(id); };

  return (
    <ChatFlotante abierta={abierta} alAbrir={() => abrir('lista')} alCerrar={cerrar} sinLeer={sinLeer}>
      {elegido ? (
        <ChatConCliente key={elegido} clienteId={elegido} nombre={nombreDe(elegido)} pedidos={pedidosDe(elegido)} alVolver={() => abrir('lista')} alCerrar={cerrar} />
      ) : (
        <>
          <CabeceraChat detalle={nuevo ? 'Elige un cliente para escribirle' : 'Llegan a cualquier hora; responde cuando estés en la tienda'} alCerrar={cerrar}
            alVolver={nuevo ? () => setNuevo(false) : undefined} />
          <div className="chat-herramientas">
            <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder={nuevo ? 'Buscar cliente' : 'Buscar un chat'} aria-label="Buscar" />
            {!nuevo && <button type="button" onClick={() => { setNuevo(true); setBuscar(''); }}>+ Nuevo chat</button>}
          </div>
          <ul className="chat-chats" aria-label={nuevo ? 'Clientes' : 'Chats'}>
            {nuevo ? (
              clientes.filter((c) => coincide(c.nombre) || coincide(c.correo)).map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => elegir(c.id)}>
                    <Avatar nombre={c.nombre} />
                    <span className="chat-chats__cuerpo">
                      <span className="chat-chats__fila"><strong>{c.nombre}</strong>{conChat.has(c.id) && <small>ya tiene chat</small>}</span>
                      <span className="chat-chats__fila"><span>{c.correo ?? `${pedidosDe(c.id).length} pedidos`}</span></span>
                    </span>
                  </button>
                </li>
              ))
            ) : (
              conversaciones.filter((c) => coincide(c.nombre_cliente ?? `Cliente ${c.usuario_id}`)).map((c) => {
                const nombre = c.nombre_cliente ?? `Cliente ${c.usuario_id}`;
                return (
                  <li key={c.usuario_id}>
                    <button type="button" onClick={() => elegir(c.usuario_id)} className={c.sin_leer ? 'is-sin-leer' : ''}>
                      <Avatar nombre={nombre} />
                      <span className="chat-chats__cuerpo">
                        <span className="chat-chats__fila"><strong>{nombre}</strong><time dateTime={c.creado_en}>{cuando(c.creado_en)}</time></span>
                        <span className="chat-chats__fila">
                          <span>{c.autor === 'tienda' && <Marca leido={Boolean(c.leido_en)} />}{c.texto}</span>
                          {c.sin_leer > 0 && <b aria-label={`${c.sin_leer} sin leer`}>{c.sin_leer}</b>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
          {!nuevo && !conversaciones.length && <p className="chat-vacio chat-vacio--lista">Todavía no hay chats. Cuando un cliente escriba aparecerá aquí, o empieza uno con «+ Nuevo chat».</p>}
        </>
      )}
    </ChatFlotante>
  );
}
