import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './AuthContext';
import { leerSesion, guardarSesion, borrarSesion, expiracionToken } from './sesion';
import { configurarApi } from '../../shared/api/api';
import {
  cerrarSesionRemota, consultarSesionActual, solicitarLogin, solicitarLoginGoogle, solicitarRegistro,
} from './authApi';
import { readApiError } from '../../shared/api/apiError';
import { reconectarSiCambioSesion } from '../../shared/api/socket';

async function pedirSesion(peticion, mensajeError) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, mensajeError);
  const { token, usuario, permisos } = await respuesta.json();
  return { token, usuario, permisos };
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
    consultarSesionActual().then(async (respuesta) => {
      if (!activo || !respuesta.ok) return; // un 401 ya cerró la sesión en apiFetch
      const { usuario, permisos } = await respuesta.json();
      if (activo) setSesion((previa) => (previa?.token === token ? { token, usuario, permisos } : previa));
    }).catch(() => {
      // Sin conexión: se conserva la sesión local; el backend la validará en cada petición.
    });
    return () => { activo = false; };
  }, [token]);

  const valor = useMemo(() => ({
    token,
    usuario: sesion?.usuario || null,
    puede: (permiso) => Boolean(sesion?.permisos?.includes(permiso)),
    avisoSesion,
    iniciarSesion: async (correo, password) =>
      abrirSesion(await pedirSesion(solicitarLogin({ correo, password }), 'No se pudo iniciar sesión.')),
    registrarse: async (datos) =>
      abrirSesion(await pedirSesion(solicitarRegistro(datos), 'No se pudo crear la cuenta.')),
    iniciarConGoogle: async (credential) =>
      abrirSesion(await pedirSesion(solicitarLoginGoogle({ credential }), 'No se pudo iniciar sesión con Google.')),
    cerrarSesion: () => {
      if (token) cerrarSesionRemota().catch(() => {});
      cerrarSesion();
    },
  }), [token, sesion, avisoSesion, abrirSesion, cerrarSesion]);

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}
