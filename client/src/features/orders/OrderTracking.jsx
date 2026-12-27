import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import socket from '../../shared/api/socket';
import { useAuth } from '../auth/AuthContext';
import { readApiError, publicErrorMessage } from '../../shared/api/apiError';
import { obtenerPedido } from './ordersApi';
import { etiquetaPago } from './estadoPago';
import AccionesPedido from './AccionesPedido';
import { useAccionesPedido } from './useAccionesPedido';
import './OrderTracking.css';
import { cargaDiferida } from '../../shared/ui/cargaDiferida';

// El mapa se descarga solo al abrir un seguimiento.
const EntregaEnVivo = cargaDiferida(() => import('../delivery/EntregaEnVivo'));

// `next` explica qué falta y quién lo hace, para que el pedido nunca parezca detenido.
const STEPS = [
  { value: 'pendiente', label: 'Confirmado', description: 'Recibimos tu compra.', next: 'La tienda va a preparar tus prendas. No tienes que hacer nada: esta página se actualiza sola.', panel: 'Pagado. Alístalo desde «Por preparar».' },
  { value: 'preparando', label: 'Preparado', description: 'Tus prendas están listas.', next: 'Tu ropa ya está empacada. Te avisaremos cuando el repartidor salga, con su nombre y el tiempo estimado.', panel: 'Listo para salir. Envíalo con un repartidor desde Repartos.' },
  { value: 'enviado', label: 'Enviado', description: 'Tu pedido va en camino.', next: 'Tu pedido va en camino. Cuando el repartidor llegue, confirma con «Ya lo recibí».', panel: 'El repartidor lo lleva. El cliente confirma al recibirlo; si no lo hace, se confirma solo.' },
  { value: 'entregado', label: 'Entregado', description: 'Pedido completado.', next: '¡Listo! Gracias por comprar en Lunaria.', panel: 'El pedido ya está con el cliente.' },
];
const ALLOWED_STATUSES = [...STEPS.map((step) => step.value), 'cancelado'];

// NUEVO: demostración local, sin buscador de IDs ni consultas a la lista de pedidos.
// `enPanel`: la abre la administración desde su panel, con sus textos y sin enlaces a la tienda.
export default function OrderTracking({ enPanel = false }) {
  const volver = enPanel ? { a: '/admin/pedidos', texto: 'Pedidos' } : { a: '/mis-pedidos', texto: 'Mis pedidos' };
  const { id } = useParams();
  const { usuario } = useAuth();
  // La ruta exige sesión y el backend solo entrega pedidos propios (o todos al administrador).
  const allowed = /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(socket.connected);
  const requestRef = useRef({ sequence: 0 });

  const fetchOrder = useCallback(() => {
    if (!allowed) return;
    const requests = requestRef.current;
    const requestId = ++requests.sequence;
    return obtenerPedido(id).then(async (response) => {
      if (!response.ok) throw await readApiError(response, 'No pudimos consultar el pedido. Vuelve a intentarlo.');
      const data = await response.json();
      if (requestId !== requests.sequence) return;
      if (Number(data.pedido?.id) !== Number(id) || !ALLOWED_STATUSES.includes(data.pedido?.estado)) {
        throw new Error('La respuesta del pedido no es válida.');
      }
      // Solo se conserva lo necesario para mostrar el seguimiento, sin información personal.
      setOrder({
        id: Number(data.pedido.id),
        estado: data.pedido.estado,
        estado_pago: data.pedido.estado_pago || 'sin_pago',
        ultimos4: data.pedido.ultimos4_pago || null,
        total: data.pedido.total,
        usuario_id: data.pedido.usuario_id,
      });
      setError('');
    }).catch((err) => {
      if (requestId === requests.sequence) {
        setError(publicErrorMessage(err, 'No pudimos consultar el pedido. Vuelve a intentarlo.'));
      }
    }).finally(() => {
      if (requestId === requests.sequence) setLoading(false);
    });
  }, [id, allowed]);

  useEffect(() => {
    if (!allowed) return;
    const requests = requestRef.current;
    const onStatus = (updatedOrder) => {
      // Se descarta cualquier notificación que corresponda a otro pedido.
      if (Number(updatedOrder?.id) === Number(id)) fetchOrder();
    };
    const onConnect = () => { setConnected(true); fetchOrder(); };
    const onDisconnect = () => setConnected(false);
    socket.on('order:status', onStatus);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    fetchOrder();
    if (!socket.connected) socket.connect();
    return () => {
      ++requests.sequence;
      socket.off('order:status', onStatus);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      // La conexión es compartida con el catálogo y el administrador.
    };
  }, [allowed, id, fetchOrder]);

  const acciones = useAccionesPedido(fetchOrder);

  if (!allowed) {
    return <section className="fashion-status"><span className="fashion-eyebrow">Seguimiento</span><h1>El número de pedido no es válido.</h1><p>Revisa tus pedidos para abrir el seguimiento correcto.</p><Link to={volver.a} className="fashion-btn-outline">{volver.texto}</Link></section>;
  }

  // NUEVO: al navegar entre referencias no se muestra temporalmente el estado de otro ID.
  const currentOrder = order?.id === Number(id) ? order : null;
  const activeStep = STEPS.findIndex((step) => step.value === currentOrder?.estado);
  const cancelled = currentOrder?.estado === 'cancelado';
  const propio = Number(currentOrder?.usuario_id) === Number(usuario?.id);

  return (
    <section className="fashion-tracking" aria-labelledby="tracking-title">
      <nav className="fashion-breadcrumb" aria-label="Ruta de navegación"><Link to={volver.a}>{volver.texto}</Link><span aria-hidden="true">/</span><span>Pedido #{id}</span></nav>
      <header className="fashion-tracking-header">
        <h1 id="tracking-title">Pedido #{id}</h1>
        <span className={`fashion-tracking-connection ${connected ? 'is-connected' : ''}`} role="status">{connected ? 'Actualizaciones en vivo' : 'Sin conexión · esperando reconexión'}</span>
      </header>
      {acciones.aviso && <div className="fashion-feedback" role="status">{acciones.aviso}</div>}
      {acciones.error && <div className="fashion-feedback fashion-feedback-error" role="alert">{acciones.error}</div>}
      {(loading || (!currentOrder && !error)) && <p className="fashion-tracking-loading" role="status">Consultando el estado de tu pedido…</p>}
      {error && <div className="fashion-feedback fashion-feedback-error" role="alert"><p>{error}{currentOrder ? ' Se muestra el último estado recibido.' : ''}</p><button type="button" className="fashion-btn-outline" onClick={fetchOrder}>Volver a intentar</button></div>}
      {currentOrder && (
        <>
          <div className={`fashion-tracking-current ${cancelled ? 'is-cancelled' : ''}`}>
            <div role="status" aria-live="polite" aria-atomic="true">
              <h2>{cancelled ? 'Pedido cancelado' : STEPS[activeStep].label}</h2>
              <p>{cancelled ? 'Este pedido fue cancelado y no se enviará.' : STEPS[activeStep][enPanel ? 'panel' : 'next']}</p>
              {(!connected || error) && <p>Última información recibida.</p>}
            </div>
            {propio && <AccionesPedido pedido={currentOrder} acciones={acciones} />}
          </div>
          {!cancelled && (
            <ol className="fashion-tracking-steps" aria-label="Progreso del pedido">
              {STEPS.map((step, index) => {
                const done = index < activeStep || currentOrder.estado === 'entregado';
                const current = index === activeStep && !done;
                return (
                  <li key={step.value} className={done ? 'is-complete' : current ? 'is-current' : ''} aria-current={index === activeStep ? 'step' : undefined}>
                    <span className="fashion-tracking-step-number" aria-hidden="true">{done ? '✓' : index + 1}</span>
                    <strong>{step.label}</strong>
                    <p>{done || current ? step.description : index === activeStep + 1 ? 'Siguiente paso' : 'Más adelante'}</p>
                  </li>
                );
              })}
            </ol>
          )}
          {!cancelled && (
            <Suspense fallback={<p className="fashion-tracking-loading" role="status">Cargando el mapa…</p>}>
              <EntregaEnVivo key={currentOrder.id} pedido={currentOrder}>
                {propio && (
                  <button type="button" className="fashion-btn-primary" onClick={() => acciones.confirmarEntrega(currentOrder)} disabled={acciones.ocupado === currentOrder.id}>
                    {acciones.ocupado === currentOrder.id ? 'Confirmando…' : 'Ya lo recibí'}
                  </button>
                )}
              </EntregaEnVivo>
            </Suspense>
          )}
          <p className={`fashion-tracking-payment is-${currentOrder.estado_pago}`}><span>Pago</span> {etiquetaPago(currentOrder.estado_pago)}{currentOrder.ultimos4 ? ` · tarjeta •••• ${currentOrder.ultimos4}` : ''}{currentOrder.total ? ` · $${Number(currentOrder.total).toFixed(2)}` : ''}</p>
        </>
      )}
      <Link to={volver.a} className="fashion-back-link">← {volver.texto}</Link>
    </section>
  );
}
