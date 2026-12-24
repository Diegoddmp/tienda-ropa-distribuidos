// Sesión de la consola en sessionStorage: se borra al cerrar la pestaña y es distinta de la
// sesión de la tienda (otro origen: localhost:5175).
const CLAVE = 'consola.sesion';
export const ROL_ADMIN = 'administrador';

// Lee el campo exp del JWT para no reutilizar un token vencido. La firma la valida el backend.
export function expiracionToken(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    return Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function sesionValida(sesion) {
  const exp = typeof sesion?.token === 'string' ? expiracionToken(sesion.token) : null;
  return Boolean(exp && exp > Date.now() && sesion.usuario?.rol === ROL_ADMIN);
}

export function leerSesion() {
  try {
    const sesion = JSON.parse(window.sessionStorage.getItem(CLAVE));
    if (sesionValida(sesion)) return sesion;
  } catch {
    // Datos dañados o almacenamiento bloqueado.
  }
  borrarSesion();
  return null;
}

export function guardarSesion({ token, usuario }) {
  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify({ token, usuario }));
  } catch {
    // Sin almacenamiento: la sesión vive solo en memoria.
  }
}

export function borrarSesion() {
  try {
    window.sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que borrar.
  }
}
