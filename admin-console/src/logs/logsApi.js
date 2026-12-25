// Consultas al servicio de Observability (solo administradores).
import { apiFetch } from '../shared/api/http';

export const obtenerResumenLogs = (parametros) => apiFetch(`/api/logs/resumen?${parametros}`);

export const buscarLogs = (parametros) => apiFetch(`/api/logs?${parametros}`);
