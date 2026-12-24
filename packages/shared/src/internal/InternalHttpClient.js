// Cliente HTTP para llamar a OTRO microservicio por la red interna.
// - Envía X-Internal-Token y propaga X-Request-ID para correlacionar logs entre servicios.
// - Convierte fallos de red en 502/504 y errores 4xx del destino en AppError con su mensaje.
// - Nunca reintenta escrituras automáticamente.
// Cada servicio lo envuelve en un cliente de dominio (por ejemplo CatalogClient), que es
// lo que ven los servicios de negocio (patrón Adapter).
const { AppError } = require('../errors/AppError');
const { requestIdActual } = require('../context/requestContext');
const { tokenInterno } = require('./internalAuth');

class InternalHttpClient {
    /** @param {{ baseUrl: string, timeoutMs?: number }} opciones */
    constructor({ baseUrl, timeoutMs = 3000 }) {
        this.baseUrl = baseUrl;
        this.timeoutMs = timeoutMs;
    }

    get(ruta, opciones) {
        return this.request(ruta, { ...opciones, method: 'GET' });
    }

    post(ruta, body, opciones) {
        return this.request(ruta, { ...opciones, method: 'POST', body });
    }

    async request(ruta, { method = 'GET', body, timeoutMs = this.timeoutMs } = {}) {
        const headers = { 'X-Internal-Token': tokenInterno(), Accept: 'application/json' };
        const requestId = requestIdActual();
        if (requestId) headers['X-Request-ID'] = requestId;
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        let respuesta;
        try {
            respuesta = await fetch(new URL(ruta, this.baseUrl), {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs)
            });
        } catch (error) {
            const timeout = error.name === 'TimeoutError' || error.name === 'AbortError';
            throw new AppError(timeout ? 504 : 502, timeout
                ? 'Un servicio interno tardó demasiado en responder'
                : 'Un servicio interno no está disponible');
        }

        const datos = await respuesta.json().catch(() => null);
        if (!respuesta.ok) {
            if (respuesta.status >= 400 && respuesta.status < 500 && datos?.message) {
                throw new AppError(respuesta.status, datos.message, { detail: datos.detail, action: datos.action });
            }
            throw new AppError(502, 'Un servicio interno respondió con un error');
        }
        return datos;
    }
}

module.exports = { InternalHttpClient };
