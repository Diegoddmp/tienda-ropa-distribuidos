const { STATUS_CODES } = require('node:http');
const { logger } = require('./logger');
const { routeLabel, isHealthRoute } = require('./log-routes');

const defaults = {
    400: ['Datos inválidos', 'Revise los datos de la solicitud e intente nuevamente.'],
    401: ['Se requiere autenticación', 'Inicie sesión para continuar.'],
    403: ['Acceso denegado', 'Verifique sus permisos para esta operación.'],
    404: ['Recurso no encontrado', 'Verifique la dirección o el identificador.'],
    409: ['Conflicto con el estado actual', 'Actualice los datos e intente nuevamente.'],
    413: ['Solicitud demasiado grande', 'Reduzca el tamaño de la solicitud.'],
    415: ['Formato de solicitud no compatible', 'Envíe el cuerpo como JSON.'],
    500: ['No se pudo completar la operación', 'Intente nuevamente más tarde.'],
    502: ['El servicio no está disponible', 'Verifique que el servicio esté activo.'],
    503: ['Servicio temporalmente no disponible', 'Intente nuevamente más tarde.'],
    504: ['Se agotó el tiempo de espera del servicio', 'Consulte el estado de la operación antes de volver a enviarla.']
};

class AppError extends Error {
    constructor(status, message, { detail, action, services } = {}) {
        const validStatus = Number.isInteger(status) && status >= 400 && status <= 599 && STATUS_CODES[status];
        const code = validStatus ? status : 500;
        const [defaultMessage, defaultAction] = defaults[code] || defaults[500];
        super(message || defaultMessage);
        this.status = code;
        this.detail = detail || this.message;
        this.action = action || defaultAction;
        this.services = services;
    }
}

function toAppError(error) {
    if (error instanceof AppError) return error;

    switch (error?.type) {
    case 'entity.parse.failed':
        return new AppError(400, 'El cuerpo JSON no es válido');
    case 'entity.too.large':
        return new AppError(413);
    case 'charset.unsupported':
    case 'encoding.unsupported':
        return new AppError(415);
    case 'request.aborted':
    case 'request.size.invalid':
        return new AppError(400, 'El cuerpo de la solicitud está incompleto');
    }

    const code = String(error?.code || '');
    if (code === '23505') return new AppError(409, 'Ya existe un registro con esos datos');
    if (code === '23503') return new AppError(400, 'La referencia indicada no existe o no se puede utilizar');
    if (['23502', '23514', '22001', '22003', '22P02'].includes(code)) {
        return new AppError(400, 'Un dato no cumple los requisitos de la operación');
    }
    if (code.startsWith('08') || [
        'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
        'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', '57P01', '57P02', '57P03', '57014', '53300'
    ].includes(code) || /^(?:timeout exceeded when trying to connect|Connection terminated due to connection timeout|Connection terminated unexpectedly|Query read timeout)$/i.test(error?.message || '')) {
        return new AppError(503, 'La base de datos no está disponible');
    }

    return new AppError(500);
}

function notFound(_req, _res, next) {
    next(new AppError(404, 'La ruta solicitada no existe'));
}

function errorHandler(error, req, res, _next) {
    if (res.writableEnded || res.destroyed) return;
    const { status, message, detail, action, services } = toAppError(error);
    const path = routeLabel(req);
    const { upstream, transaction, logEvent } = res.locals || {};
    if (upstream || !isHealthRoute(path)) {
        const event = upstream
            ? (status === 504 ? 'upstream_timeout' : 'upstream_unavailable')
            : (logEvent || (transaction && status >= 500 ? 'transaction_failed' : 'request_error'));
        logger[status >= 500 ? 'error' : 'warn'](
            status >= 500 ? 'La operación terminó con un fallo técnico' : 'La solicitud fue rechazada',
            { type: 'error', event, status, method: req.method, path, upstream, operation: transaction }
        );
    }
    if (res.headersSent) {
        res.destroy();
        return;
    }

    res.status(status).json({
        success: false,
        status,
        error: STATUS_CODES[status],
        message,
        detail,
        action,
        timestamp: new Date().toISOString(),
        mensaje: message,
        ...(services && { services })
    });
}

module.exports = { AppError, notFound, errorHandler };
