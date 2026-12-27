// Configuración de Observability leída UNA vez desde variables de entorno.
// El resto del código recibe estos valores; no lee process.env por su cuenta.
const { resolve } = require('node:path');

const logRoot = process.env.LOG_ROOT || '/logs';

function entero(valor, porDefecto, minimo) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= minimo ? n : porDefecto;
}

const config = Object.freeze({
    serviceName: 'observability',
    port: Number(process.env.OBSERVABILITY_PORT || 3004),
    host: process.env.OBSERVABILITY_HOST || '127.0.0.1',
    // Solo la consola de administración. En Docker y con Vite la consola usa el mismo origen
    // (su nginx o su proxy reenvían /api/logs), así que CORS solo aplica a otros usos locales.
    corsOrigins: ['http://localhost:5175', 'http://127.0.0.1:5175'],
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    // Archivos de logs de los demás servicios (montados en solo lectura)
    logRoot,
    logSources: process.env.LOG_SOURCES ||
        `api-gateway=${logRoot}/gateway/api-gateway,auth=${logRoot}/auth/auth,catalog=${logRoot}/catalog/catalog,sales=${logRoot}/sales/sales,realtime=${logRoot}/realtime/realtime`,
    // MongoDB (opcional): sin MONGO_URL se consultan los archivos directamente.
    mongoUrl: process.env.MONGO_URL || '',
    mongoDb: process.env.MONGO_DB || 'observability',
    ingestIntervalMs: entero(process.env.LOG_INGEST_INTERVAL_MS, 5000, 500),
    queryTimeoutMs: 8000
});

module.exports = { config };
