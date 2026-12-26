import { NavLink, useOutletContext, useSearchParams } from 'react-router-dom';
import ChatPedido from '../../delivery/ChatPedido';
import SituacionPedido from './SituacionPedido';
import './Mensajes.css';

function cuando(fecha) {
  const dia = new Date(fecha);
  const esHoy = dia.toDateString() === new Date().toDateString();
  return dia.toLocaleString([], esHoy ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
}

// Conversaciones con los clientes. A la derecha, el camino del pedido, para explicarles qué pasa.
export default function AdminMensajes() {
  const { conversaciones, pedidos } = useOutletContext();
  const [parametros] = useSearchParams();
  const elegido = Number(parametros.get('pedido')) || null;
  const pedido = pedidos.find(({ id }) => Number(id) === elegido);

  return (
    <div className={`mensajes ${pedido ? 'is-abierto' : ''}`}>
      <section className="admin-panel__section" aria-label="Conversaciones">
        {!conversaciones.length && <p className="mensajes-vacio">Todavía no hay mensajes. Cuando un cliente escriba desde su pedido, aparecerá aquí al instante.</p>}
        <ul className="mensajes-lista">
          {conversaciones.map((c) => (
            <li key={c.pedido_id}>
              <NavLink to={`/admin/mensajes?pedido=${c.pedido_id}`} className={() => (Number(c.pedido_id) === elegido ? 'is-elegida' : '')} aria-current={Number(c.pedido_id) === elegido ? 'true' : undefined}>
                <span className="mensajes-cliente"><strong>{c.nombre_cliente}</strong><time dateTime={c.creado_en}>{cuando(c.creado_en)}</time></span>
                <small>Pedido #{c.pedido_id}</small>
                <span className="mensajes-ultimo"><span>{c.autor === 'tienda' && 'Tú: '}{c.texto}</span>{c.sin_leer > 0 && <b aria-label={`${c.sin_leer} sin leer`}>{c.sin_leer}</b>}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </section>
      {pedido ? (
        <>
          <ChatPedido key={elegido} pedidoId={elegido} propio="tienda" otro={pedido.nombre_cliente} abierto={!['entregado', 'cancelado'].includes(pedido.estado)} />
          <SituacionPedido key={`s${elegido}`} pedidoId={elegido} />
        </>
      ) : <p className="mensajes-vacio">Elige una conversación para responder.</p>}
    </div>
  );
}
