// Configuración de Auth leída UNA vez desde variables de entorno.
// El resto del código recibe estos valores; no lee process.env por su cuenta.
// Excepciones deliberadas (se leen en cada uso, como antes): JWT_SECRET y JWT_EXPIRES_IN,
// que las pruebas cambian en caliente, y GOOGLE_CLIENT_ID (ver GoogleIdTokenVerifier).
const { resolve } = require('node:path');

const config = Object.freeze({
    serviceName: 'auth',
    port: Number(process.env.AUTH_PORT || 3001),
    host: process.env.AUTH_HOST || '127.0.0.1',
    corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    // Caché de intentos de login. Sin REDIS_URL se usa memoria del proceso (desarrollo y pruebas).
    redisUrl: process.env.REDIS_URL || '',
    // Solo detrás del Gateway: la IP real del cliente llega en X-Tienda-Client-IP.
    trustGatewayIp: process.env.TRUST_GATEWAY_IP === 'true',
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    migrationsDir: resolve(__dirname, '../../migrations')
});

module.exports = { config };
