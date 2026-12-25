// Botones del cliente según el estado de su pedido. «Ya lo recibí» está en el seguimiento, cuando llega el repartidor.
export default function AccionesPedido({ pedido, acciones }) {
  const ocupado = acciones.ocupado === pedido.id;
  if (pedido.estado === 'pendiente') {
    return (
      <button type="button" className="fashion-btn-outline" onClick={() => acciones.cancelar(pedido)} disabled={ocupado}>
        {ocupado ? 'Cancelando…' : 'Cancelar pedido'}
      </button>
    );
  }
  return null;
}
