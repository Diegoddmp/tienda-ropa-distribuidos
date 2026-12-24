// Cliente HTTP de la consola. Las rutas son relativas: el nginx de la consola (o Vite en
// desarrollo) las reenvía a Auth y a Observability. La consola no conoce el Gateway de la tienda.
let tokenActual = null;
let alRechazarSesion = null;

// La llama App cada vez que cambia la sesión.
export function configurarHttp({ token, onSesionRechazada }) {
  tokenActual = token || null;
  alRechazarSesion = onSesionRechazada || null;
}

export async function apiFetch(ruta, { headers, body, token, ...opciones } = {}) {
  const encabezados = { ...headers };
  if (body !== undefined) encabezados['Content-Type'] = 'application/json';
  const tokenUsado = token ?? tokenActual;
  if (tokenUsado) encabezados.Authorization = `Bearer ${tokenUsado}`;

  const respuesta = await fetch(ruta, {
    ...opciones,
    headers: encabezados,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  // Token vencido o revocado: se cierra la sesión local.
  if (respuesta.status === 401 && tokenUsado && tokenUsado === tokenActual && alRechazarSesion) {
    alRechazarSesion();
  }
  return respuesta;
}
