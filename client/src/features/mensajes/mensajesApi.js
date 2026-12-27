// Mensajes entre cada cliente y la tienda. Los sirve Sales en /api/mensajes.
// Sin `clienteId` = la conversación propia; con `clienteId` = la tienda responde a ese cliente.
import { apiFetch } from '../../shared/api/api';
import { readApiError } from '../../shared/api/apiError';

async function json(peticion, mensaje) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, mensaje);
  return respuesta.json();
}

const ruta = (clienteId, resto = '') => `/api/mensajes${clienteId ? `/clientes/${clienteId}` : ''}${resto}`;

export const listarMensajes = (clienteId) => json(apiFetch(ruta(clienteId)), 'No pudimos cargar los mensajes.');

export const enviarMensaje = (texto, clienteId) => json(
  apiFetch(ruta(clienteId), { method: 'POST', body: { texto } }), 'No pudimos enviar tu mensaje.',
);

export async function marcarMensajesLeidos(hastaId, clienteId) {
  const respuesta = await apiFetch(ruta(clienteId, '/leidos'), { method: 'PATCH', body: { hasta_id: hastaId } });
  if (!respuesta.ok) throw await readApiError(respuesta, 'No pudimos marcar los mensajes como leídos.');
}

export const listarConversaciones = () => json(apiFetch('/api/mensajes/conversaciones'), 'No se pudieron cargar los mensajes.');
