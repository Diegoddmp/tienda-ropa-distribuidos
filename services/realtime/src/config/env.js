// Configuración de Realtime leída UNA vez desde variables de entorno.
const { resolve } = require('node:path');

const config = Object.freeze({
    serviceName: 'realtime',
    port: Number(process.env.REALTIME_PORT || 3005),
    host: process.env.REALTIME_HOST || '127.0.0.1',
    corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    // Bus de eventos (Redis pub/sub) compartido con Sales. Vacío = bus en memoria (sin otros procesos).
    eventBusUrl: process.env.EVENT_BUS_URL || ''
});

module.exports = { config };
