// Construye el servidor HTTP de Auth (patrón Factory).
// No abre puertos ni aplica migraciones: eso lo hace server.js. Así las pruebas pueden
// crear el servidor con dependencias sustitutas: createAuthServer({ pool, verificarGoogle }).
const { createServer } = require('node:http');
const express = require('express');
const cors = require('cors');
const {
    requestIdMiddleware, createHttpLogger, createErrorHandler, notFound,
    registerHealthRoutes, pingDatabase
} = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { buildContainer } = require('./container');
const { createRoutes } = require('./routes');

function createAuthServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const container = buildContainer(overrides);

    // Middlewares transversales
    app.use(requestIdMiddleware());
    app.use(createHttpLogger(logger));
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['X-Request-ID'] }));
    app.use(express.json());

    const checks = { postgres: { probe: () => pingDatabase(container.pool), message: 'La base de datos no está disponible' } };
    if (container.redis) {
        checks.redis = { probe: () => container.redis.ping(), message: 'La caché no está disponible' };
    }
    registerHealthRoutes(app, { logger, checks });

    const rutas = createRoutes(container);
    app.use('/api/auth', rutas.autenticacion);
    app.use('/api/usuarios', rutas.usuarios);
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    // Cierre ordenado de la conexión a Redis junto con el servidor HTTP.
    if (container.redis) server.on('close', () => { container.redis.cerrar(); });

    return { app, server, container };
}

module.exports = { createAuthServer };
