// Rutas de Auth que el nginx de la consola deja pasar: login, sesión actual y logout.
import { apiFetch } from '../shared/api/http';

export const solicitarLogin = (datos) => apiFetch('/api/auth/login', { method: 'POST', body: datos });

export const consultarSesionActual = () => apiFetch('/api/auth/me');

export const cerrarSesionRemota = (token) => apiFetch('/api/auth/logout', { method: 'POST', token, keepalive: true });
