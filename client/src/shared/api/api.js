// Cliente HTTP único: agrega el token de sesión y avisa cuando el backend lo rechaza (401).
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

let tokenActual = null;
let alRechazarSesion = null;

export function tokenSesion() {
  return tokenActual;
}

// La llama AuthProvider cada vez que cambia la sesión.
export function configurarApi({ token, onSesionRechazada }) {
  tokenActual = token || null;
  alRechazarSesion = onSesionRechazada || null;
}

export async function apiFetch(ruta, { headers, body, ...opciones } = {}) {
  const encabezados = { ...headers };
  if (body !== undefined && !encabezados['Content-Type']) encabezados['Content-Type'] = 'application/json';
  const tokenUsado = tokenActual;
  if (tokenUsado) encabezados.Authorization = `Bearer ${tokenUsado}`;

  const respuesta = await fetch(API_URL + ruta, {
    ...opciones,
    headers: encabezados,
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });

  // Token vencido o inválido: se cierra la sesión local para que el usuario vuelva a entrar.
  if (respuesta.status === 401 && tokenUsado && tokenUsado === tokenActual && alRechazarSesion) {
    alRechazarSesion();
  }
  return respuesta;
}

// Petición pública: sin token ni manejo de sesión (catálogo visible para cualquier visitante).
export function publicFetch(ruta, opciones) {
  return fetch(API_URL + ruta, opciones);
}
