// Persistencia de la sesión en sessionStorage (sobrevive a recargar la página).
// Si el navegador bloquea el almacenamiento, la sesión vive solo en memoria.
const CLAVE = 'tienda.sesion';

// Lee el campo exp (segundos) de la parte central del JWT. No valida la firma:
// eso lo hace el backend. Solo sirve para no reutilizar un token ya vencido.
export function expiracionToken(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    return Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function tokenVigente(token) {
  const exp = expiracionToken(token);
  return Boolean(exp && exp > Date.now());
}

export function leerSesion() {
  try {
    window.localStorage.removeItem(CLAVE);
    const sesion = JSON.parse(window.sessionStorage.getItem(CLAVE));
    if (typeof sesion?.token === 'string' && sesion.usuario?.id && tokenVigente(sesion.token)) return sesion;
  } catch {
    // Datos dañados o almacenamiento bloqueado.
  }
  borrarSesion();
  return null;
}

export function guardarSesion(sesion) {
  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify({ token: sesion.token, usuario: sesion.usuario, permisos: sesion.permisos }));
  } catch {
    // Sin almacenamiento: la sesión sigue activa en memoria.
  }
}

export function borrarSesion() {
  try {
    window.sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que borrar.
  }
}

// Destino después de iniciar sesión: solo rutas internas de la tienda.
export function destinoSeguro(state) {
  const desde = state?.desde;
  return typeof desde === 'string' && desde.startsWith('/') && !/^[/\\]{2}|[\\]/.test(desde) ? desde : '/';
}
