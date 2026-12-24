// Construye el servidor HTTP de Catalog (patrón Factory).
// No abre puertos, no aplica migraciones ni inicia la sincronización de inventario: eso lo
// hace server.js. Así las pruebas pueden crear el servidor con dependencias sustitutas:
//   createCatalogServer({ pool, salesClient, cache }).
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

function createCatalogServer(overrides = {}) {
    const app = express();
    const server = createServer(app);
    const container = buildContainer(overrides);

    // Middlewares transversales
    app.use(requestIdMiddleware());
    app.use(createHttpLogger(logger));
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['X-Request-ID', 'X-Stock-Disponible'] }));
    app.use(express.json());

    const checks = { postgres: { probe: () => pingDatabase(container.pool), message: 'La base de datos no está disponible' } };
    if (container.cacheStore.nombre === 'redis') {
        checks.redis = { probe: () => container.cacheStore.ping(), message: 'La caché no está disponible' };
    }
    registerHealthRoutes(app, { logger, checks });

    const rutas = createRoutes(container);
    app.use('/api/productos', rutas.productos);
    app.use('/api/productos/:productoId/variantes', rutas.variantes);
    app.use('/api/categorias', rutas.categorias);
    app.use('/internal', rutas.internas);
    app.use(notFound);
    app.use(createErrorHandler({ logger }));

    // Al cerrar el servidor se cierra también la conexión con Redis (si existe).
    server.once('close', () => { container.cacheStore.close().catch(() => {}); });

    return { app, server, container };
}

module.exports = { createCatalogServer };
