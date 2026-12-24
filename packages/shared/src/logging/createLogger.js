// Fábrica del logger Winston de cada servicio (consola + archivos diarios rotados).
// Cada servicio llama createLogger('<nombre>') una sola vez en src/config/logger.js.
const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const { requestIdActual } = require('../context/requestContext');

const LEVELS = { error: 0, warn: 1, info: 2, http: 3, debug: 4 };

// Agrega el Request ID de la petición en curso, si el registro no trae uno propio.
const conRequestId = winston.format((info) => {
    if (!info.requestId) {
        const requestId = requestIdActual();
        if (requestId) info.requestId = requestId;
    }
    return info;
});

/**
 * @param {string} service nombre del servicio (aparece en cada registro y en la carpeta de logs)
 * @param {{ logDir?: string, level?: string }} [opciones]
 */
function createLogger(service, { logDir = process.env.LOG_DIR, level = process.env.LOG_LEVEL } = {}) {
    const nivel = Object.hasOwn(LEVELS, level) ? level : 'http';
    const dirname = resolve(logDir || resolve(process.cwd(), 'logs'), service);
    mkdirSync(dirname, { recursive: true });

    let errorReportado = false;
    function reportarErrorDeArchivo() {
        if (errorReportado) return;
        errorReportado = true;
        process.stderr.write(JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'error',
            service,
            type: 'application',
            event: 'log_storage_error',
            message: 'No se pudo escribir un archivo de logs'
        }) + '\n');
    }

    function archivoDiario(nombre, nivelArchivo) {
        const transport = new DailyRotateFile({
            dirname,
            level: nivelArchivo,
            filename: nombre + '-%DATE%.log',
            datePattern: 'YYYY-MM-DD',
            auditFile: resolve(dirname, '.' + nombre + '-audit.json'),
            utc: true,
            zippedArchive: true,
            maxSize: '10m',
            maxFiles: '14d'
        });
        transport.on('error', reportarErrorDeArchivo);
        return transport;
    }

    const logger = winston.createLogger({
        levels: LEVELS,
        level: nivel,
        defaultMeta: { service },
        format: winston.format.combine(conRequestId(), winston.format.timestamp(), winston.format.json()),
        transports: [
            new winston.transports.Console(),
            archivoDiario('application', nivel),
            archivoDiario('error', 'error')
        ]
    });
    logger.on('error', reportarErrorDeArchivo);
    return logger;
}

// Registra solo los CAMBIOS de disponibilidad de una dependencia (evita ruido en /health/ready).
function createAvailabilityLogger(logger) {
    const ultimoEstado = new Map();
    return (dependency, ready) => {
        if (ultimoEstado.get(dependency) === ready) return;
        ultimoEstado.set(dependency, ready);
        logger[ready ? 'info' : 'error'](
            ready ? 'Dependencia disponible' : 'Dependencia no disponible',
            {
                type: 'application',
                event: ready ? 'dependency_ready' : 'dependency_unavailable',
                dependency,
                status: ready ? 200 : 503
            }
        );
    };
}

module.exports = { createLogger, createAvailabilityLogger, LEVELS };
