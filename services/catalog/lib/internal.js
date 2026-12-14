// Comunicación interna entre servicios (red "internal" de Docker Compose).
// - Las rutas /internal/* no pasan por el Gateway: este solo enruta /api/* y /socket.io/.
// - Como segunda barrera, exigen el encabezado X-Internal-Token (INTERNAL_TOKEN, mínimo 32 caracteres).
// - Las llamadas propagan X-Request-ID para correlacionar los logs entre servicios.
// - Nunca se reintentan escrituras automáticamente.
const { timingSafeEqual } = require('node:crypto');
const { AppError } = require('./http-errors');
const { requestIdActual } = require('./request-context');

function tokenInterno() {
    const token = process.env.INTERNAL_TOKEN;
    if (!token || token.length < 32) {
        throw new Error('INTERNAL_TOKEN no está configurado o tiene menos de 32 caracteres');
    }
    return token;
}

function iguales(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && timingSafeEqual(x, y);
}

// Middleware para las rutas /internal/*.
function soloInterno(req, _res, next) {
    const recibido = req.headers['x-internal-token'];
    if (typeof recibido !== 'string' || !iguales(recibido, tokenInterno())) {
        return next(new AppError(403, 'Acceso interno no autorizado'));
    }
    next();
}

// Llama a otro servicio y devuelve el JSON. Convierte los fallos de red en 502/504.
async function llamarServicio(baseUrl, ruta, { method = 'GET', body, timeoutMs = 3000 } = {}) {
    const headers = { 'X-Internal-Token': tokenInterno(), Accept: 'application/json' };
    const requestId = requestIdActual();
    if (requestId) headers['X-Request-ID'] = requestId;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let respuesta;
    try {
        respuesta = await fetch(new URL(ruta, baseUrl), {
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

module.exports = { soloInterno, llamarServicio, tokenInterno };
