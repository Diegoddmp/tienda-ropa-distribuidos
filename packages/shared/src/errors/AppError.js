// Error de aplicación con código HTTP y mensajes para el usuario.
// Cualquier capa (servicio, repositorio, cliente HTTP) lanza AppError; solo el
// manejador de errores decide cómo se responde y cómo se registra.
const { STATUS_CODES } = require('node:http');

const MENSAJES_POR_DEFECTO = {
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
    /**
     * @param {number} status Código HTTP 4xx/5xx.
     * @param {string} [message]
     * @param {{ detail?: string, action?: string, services?: object, logEvent?: string }} [opciones]
     *   logEvent: nombre del evento de log (por ejemplo 'stock_insufficient'), para que la
     *   capa de negocio lo indique sin conocer Express.
     */
    constructor(status, message, { detail, action, services, logEvent } = {}) {
        const valido = Number.isInteger(status) && status >= 400 && status <= 599 && STATUS_CODES[status];
        const code = valido ? status : 500;
        const [mensajeDefecto, accionDefecto] = MENSAJES_POR_DEFECTO[code] || MENSAJES_POR_DEFECTO[500];
        super(message || mensajeDefecto);
        this.status = code;
        this.detail = detail || this.message;
        this.action = action || accionDefecto;
        this.services = services;
        this.logEvent = logEvent;
    }
}

const CODIGOS_DATO_INVALIDO = ['23502', '23514', '22001', '22003', '22P02'];
const CODIGOS_SIN_CONEXION = [
    'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
    'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', '57P01', '57P02', '57P03', '57014', '53300'
];
const MENSAJES_SIN_CONEXION = /^(?:timeout exceeded when trying to connect|Connection terminated due to connection timeout|Connection terminated unexpectedly|Query read timeout)$/i;

// Traduce errores de Express (body-parser) y de PostgreSQL a AppError.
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
    if (CODIGOS_DATO_INVALIDO.includes(code)) {
        return new AppError(400, 'Un dato no cumple los requisitos de la operación');
    }
    if (code.startsWith('08') || CODIGOS_SIN_CONEXION.includes(code) || MENSAJES_SIN_CONEXION.test(error?.message || '')) {
        return new AppError(503, 'La base de datos no está disponible');
    }

    return new AppError(500);
}

module.exports = { AppError, toAppError };
