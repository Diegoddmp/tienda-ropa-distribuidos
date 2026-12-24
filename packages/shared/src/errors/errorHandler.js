// Middlewares finales de Express: 404 y respuesta uniforme de errores.
const { STATUS_CODES } = require('node:http');
const { AppError, toAppError } = require('./AppError');
const { routeLabel, isHealthRoute } = require('../logging/routeLabels');

function notFound(_req, _res, next) {
    next(new AppError(404, 'La ruta solicitada no existe'));
}

// Cuerpo JSON uniforme de error (también lo usan respuestas especiales como el pago rechazado).
function errorBody(status, { message, detail, action, services, ...extra }) {
    return {
        success: false,
        status,
        error: STATUS_CODES[status],
        message,
        detail,
        action,
        timestamp: new Date().toISOString(),
        mensaje: message,
        ...(services && { services }),
        ...extra
    };
}

/**
 * @param {{ logger: import('winston').Logger, logUpstreamOnHealth?: boolean }} opciones
 *   logUpstreamOnHealth: el Gateway registra fallos de destino incluso en rutas de salud.
 */
function createErrorHandler({ logger, logUpstreamOnHealth = false }) {
    return function errorHandler(error, req, res, _next) {
        if (res.writableEnded || res.destroyed) return;
        const appError = toAppError(error);
        const { status, message, detail, action, services } = appError;
        const path = routeLabel(req);
        const { upstream, transaction, logEvent } = res.locals || {};

        if ((logUpstreamOnHealth && upstream) || !isHealthRoute(path)) {
            const event = upstream
                ? (status === 504 ? 'upstream_timeout' : 'upstream_unavailable')
                : (appError.logEvent || logEvent || (transaction && status >= 500 ? 'transaction_failed' : 'request_error'));
            logger[status >= 500 ? 'error' : 'warn'](
                status >= 500 ? 'La operación terminó con un fallo técnico' : 'La solicitud fue rechazada',
                { type: 'error', event, status, method: req.method, path, upstream, operation: transaction }
            );
        }
        if (res.headersSent) {
            res.destroy();
            return;
        }
        res.status(status).json(errorBody(status, { message, detail, action, services }));
    };
}

module.exports = { notFound, createErrorHandler, errorBody };
