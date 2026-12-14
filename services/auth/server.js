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
const { requestIdMiddleware } = require('./lib/request-context');
const { migrarAlIniciar } = require('./lib/migrate');
const { crearAuthRoutes, health } = require('./routes/auth.routes');

function createAuthServer(pool = require('./config/db').pool, opciones = {}) {
    const app = express();
    const logAvailability = createAvailabilityLogger();
    app.use(requestIdMiddleware());
    app.use(httpLogger);
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'], exposedHeaders: ['X-Request-ID'] }));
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
    const { pool } = require('./config/db');
    // Primero se aplican las migraciones pendientes de auth_db; luego se aceptan peticiones.
    migrarAlIniciar(pool, resolve(__dirname, 'migrations'), logger).then(() => {
        createAuthServer(pool).listen(port, host, () => {
            logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
        });
    }, (error) => {
        logger.error('No se pudo preparar la base de datos', { type: 'application', event: 'startup_failed', code: error.code });
        process.exit(1);
    });
}

module.exports = { createAuthServer };
