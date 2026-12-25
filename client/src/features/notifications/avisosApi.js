// Avisos del usuario; el administrador recibe también los de la tienda. Los sirve Sales.
import { apiFetch } from '../../shared/api/api';
import { readApiError } from '../../shared/api/apiError';

async function json(peticion, mensaje) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, mensaje);
  return respuesta.json();
}

export const listarAvisos = () => json(apiFetch('/api/avisos'), 'No se pudieron cargar los avisos.');

export const marcarAvisosLeidos = (hasta) => json(
  apiFetch('/api/avisos/leidos', { method: 'PATCH', body: { hasta } }), 'No se pudieron marcar los avisos.',
);
