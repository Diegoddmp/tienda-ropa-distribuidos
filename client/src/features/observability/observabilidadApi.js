// Endpoints del servicio de logs (observabilidad).
import { apiFetch } from '../../shared/api/api';

export const obtenerResumenLogs = (parametros) => apiFetch(`/api/logs/resumen?${parametros}`);

export const buscarLogs = (parametros) => apiFetch(`/api/logs?${parametros}`);
