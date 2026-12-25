// Repartos y repartidores. Los sirve Sales; cada cambio devuelve el panel actualizado.
import { apiFetch } from '../../../shared/api/api';
import { readApiError } from '../../../shared/api/apiError';

async function json(peticion, mensaje) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, mensaje);
  return respuesta.json();
}

export const obtenerRepartos = () => json(apiFetch('/api/repartos'), 'No se pudieron cargar los repartos.');

export const despachar = (repartidorId, pedidos) => json(
  apiFetch('/api/repartos', { method: 'POST', body: { repartidor_id: repartidorId, pedidos } }), 'No se pudo enviar al repartidor.',
);

export const guardarRepartidor = (datos, id) => json(
  apiFetch(`/api/repartos/repartidores${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: datos }), 'No se pudo guardar el repartidor.',
);
