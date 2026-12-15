import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './AuthContext';
import { leerSesion, guardarSesion, borrarSesion, expiracionToken } from './sesion';
import { apiFetch, configurarApi } from '../services/api';
import { readApiError } from '../services/apiError';
import { reconectarSiCambioSesion } from '../services/socket';

async function pedirSesion(ruta, datos, mensajeError) {
  const respuesta = await apiFetch(ruta, { method: 'POST', body: datos });
  if (!respuesta.ok) throw await readApiError(respuesta, mensajeError);
  const { token, usuario } = await respuesta.json();
  return { token, usuario };
}

export default function AuthProvider({ children }) {
  const [sesion, setSesion] = useState(() => {
    // Se configura antes del primer render para que las primeras peticiones
    // y la primera conexión de Socket.IO ya lleven el token guardado.
    const guardada = leerSesion();
    configurarApi({ token: guardada?.token });
    return guardada;
  });
  // Mensaje para la pantalla de login cuando la sesión terminó sola (expiró o fue rechazada).
  const [avisoSesion, setAvisoSesion] = useState('');

  const abrirSesion = useCallback((nueva) => {
    guardarSesion(nueva);
    setAvisoSesion('');
    setSesion(nueva);
  }, []);

  const cerrarSesion = useCallback((aviso = '') => {
    borrarSesion();
    setAvisoSesion(aviso);
    setSesion(null);
  }, []);

  const token = sesion?.token || null;

  // Mantener el cliente HTTP y Socket.IO con el token actual.
  useEffect(() => {
    configurarApi({
      token,
      onSesionRechazada: () => cerrarSesion('Tu sesión expiró o ya no es válida. Inicia sesión nuevamente.'),
    });
    reconectarSiCambioSesion();
  }, [token, cerrarSesion]);

  // Cerrar la sesión automáticamente cuando vence el token.
  useEffect(() => {
    if (!token) return;
    const exp = expiracionToken(token);
    if (!exp) return;
    const espera = Math.min(exp - Date.now(), 2_147_000_000);
    const temporizador = setTimeout(() => cerrarSesion('Tu sesión expiró. Inicia sesión nuevamente.'), Math.max(espera, 0));
    return () => clearTimeout(temporizador);
  }, [token, cerrarSesion]);

  // Al abrir la tienda con una sesión guardada, confirmar con el backend que sigue siendo válida.
  useEffect(() => {
    if (!token) return;
    let activo = true;
    apiFetch('/api/auth/me').then(async (respuesta) => {
      if (!activo || !respuesta.ok) return; // un 401 ya cerró la sesión en apiFetch
      const { usuario } = await respuesta.json();
      if (activo) setSesion((previa) => (previa?.token === token ? { token, usuario } : previa));
    }).catch(() => {
      // Sin conexión: se conserva la sesión local; el backend la validará en cada petición.
    });
    return () => { activo = false; };
  }, [token]);

  const valor = useMemo(() => ({
    token,
    usuario: sesion?.usuario || null,
    esAdmin: sesion?.usuario?.rol === 'administrador',
    avisoSesion,
    iniciarSesion: async (correo, password) =>
      abrirSesion(await pedirSesion('/api/auth/login', { correo, password }, 'No se pudo iniciar sesión.')),
    registrarse: async (datos) =>
      abrirSesion(await pedirSesion('/api/auth/registro', datos, 'No se pudo crear la cuenta.')),
    iniciarConGoogle: async (credential) =>
      abrirSesion(await pedirSesion('/api/auth/google', { credential }, 'No se pudo iniciar sesión con Google.')),
    cerrarSesion: () => {
      if (token) apiFetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});
      cerrarSesion();
    },
  }), [token, sesion, avisoSesion, abrirSesion, cerrarSesion]);

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}
