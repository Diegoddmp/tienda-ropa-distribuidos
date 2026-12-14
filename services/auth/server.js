const { createServer } = require('node:http');
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.AUTH_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const express = require('express');
const cors = require('cors');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { logger, createAvailabilityLogger } = require('./lib/logger');
const { httpLogger } = require('./lib/http-logger');
const { crearAuthRoutes, health } = require('./routes/auth.routes');

function createAuthServer(pool = require('./config/db').pool, opciones = {}) {
    const app = express();
    const logAvailability = createAvailabilityLogger();
    app.use(httpLogger);
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'] }));
    app.use(express.json());

    app.get('/health', health);
    app.get('/health/ready', async (_req, res) => {
        try {
            await pool.query({ text: 'SELECT NOW()', query_timeout: 1500 });
            logAvailability('postgres', true);
            res.json({ status: 'ready' });
        } catch {
            logAvailability('postgres', false);
            throw new AppError(503, 'La base de datos no está disponible');
        }
    });

    app.use('/api/auth', crearAuthRoutes(pool, opciones));
    app.use(notFound);
    app.use(errorHandler);

    return createServer(app);
}

if (require.main === module) {
    // Falla al arrancar si falta el secreto, en vez de fallar en el primer login.
    require('./lib/auth').secretoJwt();
    const port = Number(process.env.AUTH_PORT || 3001);
    const host = process.env.AUTH_HOST || '127.0.0.1';
    createAuthServer().listen(port, host, () => {
        logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
    });
}

module.exports = { createAuthServer };
