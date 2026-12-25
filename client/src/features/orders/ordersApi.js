// Endpoints del servicio de pedidos (cliente y administración).
import { apiFetch } from '../../shared/api/api';

export const listarPedidos = () => apiFetch('/api/pedidos');

// Solo los pedidos de la propia cuenta, también para el administrador.
export const listarMisPedidos = () => apiFetch('/api/pedidos?alcance=propios');

export const obtenerPedido = (id) => apiFetch(`/api/pedidos/${id}`);

export const cambiarEstadoPedido = (id, cuerpo) => apiFetch(`/api/pedidos/${id}/estado`, {
  method: 'PATCH',
  body: cuerpo,
});
