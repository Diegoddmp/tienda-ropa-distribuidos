// Construye el servidor HTTP de Sales (patrón Factory).
// Sales no abre WebSockets: publica sus eventos en el bus y el servicio Realtime los entrega.
// No abre puertos ni aplica migraciones: eso lo hace server.js. Así las pruebas pueden
// crear el servidor con dependencias sustitutas: createSalesServer({ pool, catalogClient, eventBus }).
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
const { EventBusNotifier } = require('./infrastructure/events/EventBusNotifier');

function createSalesServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const httpLogger = createHttpLogger(logger);
    const sessionChecker = overrides.sessionChecker || new SessionChecker();

    // Tiempo real distribuido: los eventos de negocio se publican en el bus (Redis en Docker).
    const notifier = overrides.eventBus ? new EventBusNotifier({ bus: overrides.eventBus }) : undefined;
    const container = buildContainer({ ...overrides, sessionChecker, notifier });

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
    app.use('/api/avisos', rutas.avisos);
    app.use('/api/mensajes', rutas.mensajes);
    app.use('/api/repartos', rutas.repartos);
    app.use('/internal', rutas.internas);
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    // Al cerrar el servidor se cierra también la conexión con el bus de eventos.
    server.on('close', () => { overrides.eventBus?.cerrar?.(); });

    return { app, server, container };
}

module.exports = { createSalesServer };
