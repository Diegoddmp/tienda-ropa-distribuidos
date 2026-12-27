// Entrega de un pedido. La sirve Sales.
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

// Minutos hasta el punto marcado, con el mismo camino más corto que usará el repartidor.
export const estimarEntrega = ({ lat, lng }, señal) => json(
  apiFetch(`/api/pedidos/estimado?${new URLSearchParams({ lat, lng })}`, { signal: señal }), 'No pudimos calcular el tiempo de entrega.',
);
