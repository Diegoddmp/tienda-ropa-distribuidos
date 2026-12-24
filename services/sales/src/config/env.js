// Configuración de Sales leída UNA vez desde variables de entorno.
// El resto del código recibe estos valores; no lee process.env por su cuenta.
const { resolve } = require('node:path');

const config = Object.freeze({
    serviceName: 'sales',
    port: Number(process.env.SALES_PORT || 3003),
    host: process.env.SALES_HOST || '127.0.0.1',
    catalogUrl: process.env.CATALOG_URL || 'http://127.0.0.1:3002',
    corsOrigins: ['http://localhost:5173', 'http://localhost:5174'],
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    migrationsDir: resolve(__dirname, '../../migrations')
});

module.exports = { config };
