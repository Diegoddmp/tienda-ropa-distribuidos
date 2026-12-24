// Construye el servidor HTTP + Socket.IO de Sales (patrón Factory).
// No abre puertos ni aplica migraciones: eso lo hace server.js. Así las pruebas pueden
// crear el servidor con dependencias sustitutas: createSalesServer({ pool, catalogClient }).
const { createServer } = require('node:http');
const express = require('express');
const cors = require('cors');
const {
    requestIdMiddleware, createHttpLogger, createErrorHandler, notFound,
    registerHealthRoutes, pingDatabase, SessionChecker
} = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { buildContainer } = require('./container');
const { createRoutes } = require('./routes');
const { createSocketServer } = require('./infrastructure/realtime/socketServer');
const { SocketNotifier } = require('./infrastructure/realtime/SocketNotifier');

function createSalesServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const httpLogger = createHttpLogger(logger);
    const sessionChecker = overrides.sessionChecker || new SessionChecker();

    // Tiempo real: el notificador de negocio publica por este servidor Socket.IO.
    const io = createSocketServer({ httpServer: server, corsOrigins: config.corsOrigins, sessionChecker, logger, httpLogger });
    const container = buildContainer({ ...overrides, sessionChecker, notifier: new SocketNotifier({ io }) });

    // Middlewares transversales
    app.use(requestIdMiddleware());
    app.use(httpLogger);
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['X-Request-ID'] }));
    app.use(express.json());

    registerHealthRoutes(app, {
        logger,
        checks: { postgres: { probe: () => pingDatabase(container.pool), message: 'La base de datos no está disponible' } }
    });

    const rutas = createRoutes(container);
    app.use('/api/pedidos', rutas.pedidos);
    app.use('/api/inventario', rutas.inventario);
    app.use('/api/pagos', rutas.pagos);
    app.use('/internal', rutas.internas);
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    return { app, server, io, container };
}

module.exports = { createSalesServer };
