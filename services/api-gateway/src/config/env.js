// Configuración del Gateway leída UNA vez desde variables de entorno.
const { resolve } = require('node:path');

const config = Object.freeze({
    serviceName: 'api-gateway',
    port: Number(process.env.GATEWAY_PORT || 3000),
    host: process.env.GATEWAY_HOST || '127.0.0.1',
    dockerDns: process.env.GATEWAY_DOCKER_DNS === 'true',
    frontendOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    upstreams: {
        authUrl: process.env.AUTH_URL || 'http://127.0.0.1:3001',
        catalogUrl: process.env.CATALOG_URL || 'http://127.0.0.1:3002',
        salesUrl: process.env.SALES_URL || 'http://127.0.0.1:3003',
        // Tiempo real (Socket.IO): servicio propio, separado de Sales.
        realtimeUrl: process.env.REALTIME_URL || 'http://127.0.0.1:3005'
    }
});

module.exports = { config };
