import { useCallback, useEffect, useState } from 'react';
import Login from '../auth/Login';
import PanelLogs from '../logs/PanelLogs';
import { cerrarSesionRemota, consultarSesionActual } from '../auth/authApi';
import { borrarSesion, expiracionToken, guardarSesion, leerSesion, ROL_ADMIN } from '../auth/sesion';
import { configurarHttp } from '../shared/api/http';

// Consola de administración: sin sesión de administrador muestra el login; con ella, el panel de logs.
export default function App() {
  const [sesion, setSesion] = useState(() => {
    const guardada = leerSesion();
    configurarHttp({ token: guardada?.token });
    return guardada;
  });
  const [aviso, setAviso] = useState('');
  const token = sesion?.token || null;

  const terminar = useCallback((mensaje = '') => {
    borrarSesion();
    setAviso(mensaje);
    setSesion(null);
  }, []);

  const ingresar = useCallback((nueva) => {
    guardarSesion(nueva);
    setAviso('');
    setSesion(nueva);
  }, []);

  const salir = useCallback(() => {
    if (token) cerrarSesionRemota(token).catch(() => {});
    terminar();
  }, [token, terminar]);

  // El cliente HTTP siempre usa el token vigente; un 401 cierra la sesión.
  useEffect(() => {
    configurarHttp({ token, onSesionRechazada: () => terminar('Tu sesión expiró o fue cerrada. Ingresa nuevamente.') });
  }, [token, terminar]);

  // Cierre automático al vencer el token.
  useEffect(() => {
    const exp = token ? expiracionToken(token) : null;
    if (!exp) return undefined;
    const id = setTimeout(() => terminar('Tu sesión expiró. Ingresa nuevamente.'), Math.max(Math.min(exp - Date.now(), 2_147_000_000), 0));
    return () => clearTimeout(id);
  }, [token, terminar]);

  // Con una sesión guardada, confirmar con Auth que sigue vigente y que el rol no cambió.
  useEffect(() => {
    if (!token) return undefined;
    let activo = true;
    consultarSesionActual().then(async (respuesta) => {
      if (!activo || !respuesta.ok) return; // un 401 ya cerró la sesión
      const { usuario } = await respuesta.json();
      if (!activo) return;
      if (usuario?.rol !== ROL_ADMIN) terminar('Esta consola es solo para administradores.');
      else setSesion((previa) => (previa?.token === token ? { token, usuario } : previa));
    }).catch(() => {
      // Sin conexión: Observability valida el token en cada consulta.
    });
    return () => { activo = false; };
  }, [token, terminar]);

  return (
    <div className="fashion-store consola">
      {sesion
        ? <main className="consola__main"><PanelLogs usuario={sesion.usuario} onCerrarSesion={salir} /></main>
        : <Login onIngresar={ingresar} aviso={aviso} />}
    </div>
  );
}
