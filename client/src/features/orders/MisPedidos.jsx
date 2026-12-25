import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import socket from '../../shared/api/socket';
import { listarMisPedidos } from './ordersApi';
import AccionesPedido from './AccionesPedido';
import { useAccionesPedido } from './useAccionesPedido';
import { readApiError, publicErrorMessage } from '../../shared/api/apiError';
import { etiquetaPago } from './estadoPago';
import '../auth/Auth.css';

const ETIQUETAS = {
  pendiente: 'Confirmado',
  preparando: 'En preparación',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

// Pedidos del cliente autenticado. El backend filtra por el usuario del token:
// aquí nunca llegan pedidos de otras personas.
export default function MisPedidos() {
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      const respuesta = await listarMisPedidos();
      if (!respuesta.ok) throw await readApiError(respuesta, 'No pudimos consultar tus pedidos.');
      setPedidos(await respuesta.json());
      setError('');
    } catch (err) {
      setError(publicErrorMessage(err, 'No pudimos consultar tus pedidos.'));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(cargar);
    // El backend envía order:status solo al dueño del pedido y a los administradores.
    socket.on('order:status', cargar);
    socket.on('order:new', cargar);
    if (!socket.connected) socket.connect();
    return () => {
      socket.off('order:status', cargar);
      socket.off('order:new', cargar);
    };
  }, [cargar]);

  const acciones = useAccionesPedido(cargar);

  return (
    <section className="my-orders" aria-labelledby="my-orders-title">
      <span className="fashion-eyebrow">Tu cuenta</span>
      <h1 id="my-orders-title">Mis pedidos.</h1>

      {acciones.aviso && <div className="fashion-feedback" role="status">{acciones.aviso}</div>}
      {(error || acciones.error) && <div className="fashion-feedback fashion-feedback-error" role="alert">{error || acciones.error}</div>}
      {cargando && <p className="my-orders-empty" role="status">Consultando tus pedidos…</p>}

      {!cargando && pedidos.length === 0 && !error && (
        <p className="my-orders-empty">Aún no tienes pedidos. <Link to="/">Explora la colección</Link>.</p>
      )}

      {pedidos.length > 0 && (
        <ul className="my-orders-list">
          {pedidos.map((pedido) => (
            <li key={pedido.id} className="my-orders-item">
              <div>
                <h2>
                  Pedido #{pedido.id}
                  <span className={`my-orders-status is-${pedido.estado}`}>{ETIQUETAS[pedido.estado] || pedido.estado}</span>
                  <span className={`my-orders-status is-pago-${pedido.estado_pago || 'sin_pago'}`}>{etiquetaPago(pedido.estado_pago)}</span>
                </h2>
                <p className="my-orders-meta">
                  {new Date(pedido.fecha_pedido).toLocaleString()} · ${Number(pedido.total).toFixed(2)}
                </p>
              </div>
              <div className="my-orders-actions">
                <Link to={`/seguimiento/${pedido.id}`} className="fashion-btn-outline">Ver seguimiento</Link>
                <AccionesPedido pedido={pedido} acciones={acciones} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
