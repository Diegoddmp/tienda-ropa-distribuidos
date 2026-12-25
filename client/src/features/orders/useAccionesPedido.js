import { useState } from 'react';
import { cambiarEstadoPedido } from './ordersApi';
import { readApiError, publicErrorMessage } from '../../shared/api/apiError';

// Lo que el cliente puede hacer con su propio pedido: cancelarlo si está pendiente y confirmar
// que lo recibió cuando llega el repartidor. Lo usan «Mis pedidos» y el seguimiento.
export function useAccionesPedido(alTerminar) {
  const [ocupado, setOcupado] = useState(null);
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');

  const cambiarEstado = async (pedido, cuerpo, mensajeOk, mensajeError) => {
    setOcupado(pedido.id);
    setAviso('');
    setError('');
    try {
      const respuesta = await cambiarEstadoPedido(pedido.id, cuerpo);
      if (!respuesta.ok) throw await readApiError(respuesta, mensajeError);
      const datos = await respuesta.json().catch(() => null);
      setAviso(`Pedido #${pedido.id}: ${mensajeOk ?? datos?.mensaje ?? 'actualizado'}.`);
      await alTerminar();
    } catch (err) {
      setError(publicErrorMessage(err, mensajeError));
    } finally {
      setOcupado(null);
    }
  };

  const confirmarEntrega = (pedido) => {
    if (!window.confirm(`¿Ya tienes en tus manos el pedido #${pedido.id}? Quedará como entregado.`)) return;
    cambiarEstado(pedido, { estado: 'entregado', observacion: 'Recibido por el cliente' },
      'gracias por confirmar que lo recibiste', 'No se pudo confirmar la entrega.');
  };

  const cancelar = (pedido) => {
    if (!window.confirm(`¿Cancelar el pedido #${pedido.id}? Las prendas vuelven al inventario${pedido.estado_pago === 'aprobado' ? ' y el pago se reembolsa (simulado)' : ''}.`)) return;
    cambiarEstado(pedido, { estado: 'cancelado', observacion: 'Cancelado por el cliente' },
      null, 'No se pudo cancelar el pedido.');
  };

  return { ocupado, aviso, error, confirmarEntrega, cancelar };
}
