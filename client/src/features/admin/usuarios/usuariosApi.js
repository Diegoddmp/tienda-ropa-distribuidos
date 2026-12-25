// Endpoints de gestión de usuarios (servicio Auth).
import { apiFetch } from '../../../shared/api/api';
import { readApiError } from '../../../shared/api/apiError';

async function pedir(ruta, opciones) {
  const respuesta = await apiFetch('/api/usuarios' + ruta, opciones);
  if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo completar la operación.');
  return respuesta.json();
}

export function listarUsuarios(filtros, signal) {
  const consulta = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor !== ''));
  return pedir('?' + consulta, { signal });
}

export const listarRoles = (signal) => pedir('/roles', { signal });

export const crearUsuario = (datos) => pedir('', { method: 'POST', body: datos });

export const cambiarRolUsuario = (id, rol) => pedir(`/${id}/rol`, { method: 'PATCH', body: { rol } });

export const cambiarEstadoUsuario = (id, activo) => pedir(`/${id}/estado`, { method: 'PATCH', body: { activo } });
