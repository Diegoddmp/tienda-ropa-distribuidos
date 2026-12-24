// Endpoints del servicio de pedidos (cliente y administración).
import { apiFetch } from '../../shared/api/api';

export const listarPedidos = () => apiFetch('/api/pedidos');

export const obtenerPedido = (id) => apiFetch(`/api/pedidos/${id}`);

export const cambiarEstadoPedido = (id, cuerpo) => apiFetch(`/api/pedidos/${id}/estado`, {
  method: 'PATCH',
  body: cuerpo,
});
