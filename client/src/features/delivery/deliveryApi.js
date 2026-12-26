// Entrega y chat de un pedido. Los sirve Sales.
import { apiFetch } from '../../shared/api/api';
import { readApiError } from '../../shared/api/apiError';

async function json(peticion, mensaje) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, mensaje);
  return respuesta.json();
}

export const obtenerDatosEntrega = () => json(apiFetch('/api/pedidos/datos-entrega'), 'No pudimos cargar el mapa de entrega.');

export const obtenerEntrega = (id) => json(apiFetch(`/api/pedidos/${id}/entrega`), 'No pudimos cargar el mapa de tu entrega.');

export const cotizarCambio = (id, { lat, lng }) => json(
  apiFetch(`/api/pedidos/${id}/entrega/cotizacion?${new URLSearchParams({ lat, lng })}`), 'No pudimos calcular el recargo.',
);

export const cambiarEntrega = (id, cuerpo) => json(
  apiFetch(`/api/pedidos/${id}/entrega`, { method: 'PATCH', body: cuerpo }), 'No pudimos cambiar el lugar de entrega.',
);

export const listarMensajes = (id) => json(apiFetch(`/api/pedidos/${id}/mensajes`), 'No pudimos cargar el chat.');

export async function marcarMensajesLeidos(id, hastaId) {
  const respuesta = await apiFetch(`/api/pedidos/${id}/mensajes/leidos`, { method: 'PATCH', body: { hasta_id: hastaId } });
  if (!respuesta.ok) throw await readApiError(respuesta, 'No pudimos marcar los mensajes como leídos.');
}

export const listarConversaciones = () => json(apiFetch('/api/pedidos/conversaciones'), 'No se pudieron cargar los mensajes.');

export const enviarMensaje = (id, texto) => json(
  apiFetch(`/api/pedidos/${id}/mensajes`, { method: 'POST', body: { texto } }), 'No pudimos enviar tu mensaje.',
);
