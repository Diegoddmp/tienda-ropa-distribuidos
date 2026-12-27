// Configuración de Catalog leída UNA vez desde variables de entorno.
// El resto del código recibe estos valores; no lee process.env por su cuenta.
const { resolve } = require('node:path');

// Entero positivo o el valor por defecto (por ejemplo, CACHE_TTL_SECONDS vacío o inválido).
function enteroPositivo(valor, porDefecto) {
    const numero = Number(valor);
    return Number.isInteger(numero) && numero > 0 ? numero : porDefecto;
}

const config = Object.freeze({
    serviceName: 'catalog',
    port: Number(process.env.CATALOG_PORT || 3002),
    host: process.env.CATALOG_HOST || '127.0.0.1',
    salesUrl: process.env.SALES_URL || 'http://127.0.0.1:3003',
    corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    migrationsDir: resolve(__dirname, '../../migrations'),
    // Caché distribuida (Redis) del catálogo. Sin REDIS_URL el servicio funciona sin caché.
    redisUrl: process.env.REDIS_URL || null,
    cacheTtlSeconds: enteroPositivo(process.env.CACHE_TTL_SECONDS, 60)
});

module.exports = { config };
