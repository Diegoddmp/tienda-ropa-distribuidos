// Construye el servidor de tiempo real (patrón Factory): HTTP mínimo (/health) + Socket.IO.
// No conoce pedidos ni inventario: solo autentica conexiones, las ubica en salas y reenvía
// lo que llega por el bus de eventos. Las pruebas inyectan un bus en memoria:
//   createRealtimeServer({ eventBus, sessionChecker })
const { createServer } = require('node:http');
const express = require('express');
const {
    requestIdMiddleware, createHttpLogger, createErrorHandler, notFound,
    registerHealthRoutes, SessionChecker, MemoryEventBus
} = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { createSocketServer } = require('./infrastructure/socketServer');
const { EventRelay } = require('./services/EventRelay');

function createRealtimeServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const httpLogger = createHttpLogger(logger);
    const sessionChecker = overrides.sessionChecker || new SessionChecker();
    const bus = overrides.eventBus || new MemoryEventBus();

    const io = createSocketServer({ httpServer: server, corsOrigins: config.corsOrigins, sessionChecker, logger, httpLogger });
    const relay = new EventRelay({ io, bus, logger });
    const listo = relay.iniciar().catch(() => {
        logger.error('No se pudo suscribir al bus de eventos', { type: 'application', event: 'realtime_subscribe_failed' });
    });

    app.use(requestIdMiddleware());
    app.use(httpLogger);
    registerHealthRoutes(app, {
        logger,
        checks: bus.ping ? { 'event-bus': { probe: () => bus.ping(), message: 'El bus de eventos no está disponible' } } : {}
    });
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    server.on('close', () => { relay.detener(); bus.cerrar?.(); });

    return { app, server, io, relay, bus, listo };
}

module.exports = { createRealtimeServer };
