// Endpoints del servicio de autenticación. Los componentes no conocen las URLs.
import { apiFetch } from '../../shared/api/api';

export const solicitarLogin = (datos) => apiFetch('/api/auth/login', { method: 'POST', body: datos });

export const solicitarRegistro = (datos) => apiFetch('/api/auth/registro', { method: 'POST', body: datos });

export const solicitarLoginGoogle = (datos) => apiFetch('/api/auth/google', { method: 'POST', body: datos });

export const consultarSesionActual = () => apiFetch('/api/auth/me');

export const cerrarSesionRemota = () => apiFetch('/api/auth/logout', { method: 'POST', keepalive: true });
