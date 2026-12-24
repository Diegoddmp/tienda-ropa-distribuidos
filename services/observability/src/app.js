// Construye el servidor HTTP de Observability (patrón Factory).
// No abre puertos ni inicia el ingestor: eso lo hace server.js. Así las pruebas pueden crear
// el servidor con dependencias sustitutas: createObservabilityServer({ logStore }).
const { createServer } = require('node:http');
const express = require('express');
const cors = require('cors');
const {
    requestIdMiddleware, createHttpLogger, createErrorHandler, notFound, registerHealthRoutes
} = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { buildContainer } = require('./container');
const { createRoutes } = require('./routes');

function createObservabilityServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const container = buildContainer(overrides);

    // Middlewares transversales
    app.use(requestIdMiddleware());
    app.use(createHttpLogger(logger));
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['X-Request-ID'] }));

    registerHealthRoutes(app, { logger, checks: container.healthChecks });

    const rutas = createRoutes(container);
    app.use('/api/logs', rutas.logs);
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    return { app, server, container };
}

module.exports = { createObservabilityServer };
