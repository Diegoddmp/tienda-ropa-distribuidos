const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');

const service = 'api-gateway';
const levels = { error: 0, warn: 1, info: 2, http: 3, debug: 4 };
const level = Object.hasOwn(levels, process.env.LOG_LEVEL) ? process.env.LOG_LEVEL : 'http';
const dirname = resolve(process.env.LOG_DIR || resolve(__dirname, '../logs'), service);
mkdirSync(dirname, { recursive: true });

let fileErrorReported = false;
function reportFileError() {
    if (fileErrorReported) return;
    fileErrorReported = true;
    process.stderr.write(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        service,
        type: 'application',
        event: 'log_storage_error',
        message: 'No se pudo escribir un archivo de logs'
    }) + '\n');
}

function dailyFile(name, fileLevel) {
    const transport = new DailyRotateFile({
        dirname,
        level: fileLevel,
        filename: name + '-%DATE%.log',
        datePattern: 'YYYY-MM-DD',
        auditFile: resolve(dirname, '.' + name + '-audit.json'),
        utc: true,
        zippedArchive: true,
        maxSize: '10m',
        maxFiles: '14d'
    });
    transport.on('error', reportFileError);
    return transport;
}

const logger = winston.createLogger({
    levels,
    level,
    defaultMeta: { service },
    format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
    transports: [
        new winston.transports.Console(),
        dailyFile('application', level),
        dailyFile('error', 'error')
    ]
});
logger.on('error', reportFileError);

function createAvailabilityLogger() {
    const lastState = new Map();
    return (dependency, ready) => {
        if (lastState.get(dependency) === ready) return;
        lastState.set(dependency, ready);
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

module.exports = { logger, createAvailabilityLogger };
