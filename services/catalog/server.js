const { createServer } = require('node:http');
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.CATALOG_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const express = require('express');
const cors = require('cors');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { logger, createAvailabilityLogger } = require('./lib/logger');
const { httpLogger } = require('./lib/http-logger');
const { requestIdMiddleware } = require('./lib/request-context');
const { migrarAlIniciar } = require('./lib/migrate');

function createCatalogServer() {
    const { pool } = require('./config/db');
    const productosRoutes = require('./routes/productos.routes');
    const variantesRoutes = require('./routes/variantes.routes');
    const categoriasRoutes = require('./routes/categorias.routes');
    const internalRoutes = require('./routes/internal.routes');
    const app = express();
    const logAvailability = createAvailabilityLogger();
    app.use(requestIdMiddleware());
    app.use(httpLogger);
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'], exposedHeaders: ['X-Request-ID', 'X-Stock-Disponible'] }));
    app.use(express.json());

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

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

    app.use('/api/productos', productosRoutes);
    app.use('/api/productos/:productoId/variantes', variantesRoutes);
    app.use('/api/categorias', categoriasRoutes);
    app.use('/internal', internalRoutes);
    app.use(notFound);
    app.use(errorHandler);

    return createServer(app);
}

if (require.main === module) {
    const port = Number(process.env.CATALOG_PORT || 3002);
    const host = process.env.CATALOG_HOST || '127.0.0.1';
    require('./lib/auth').secretoJwt();
    require('./lib/internal').tokenInterno();
    const { pool } = require('./config/db');
    // Primero se aplican las migraciones pendientes de catalog_db; luego se aceptan peticiones.
    migrarAlIniciar(pool, resolve(__dirname, 'migrations'), logger).then(() => {
        const timer = require('./lib/altas-inventario').sincronizarAltas(pool);
        createCatalogServer().once('close', () => clearInterval(timer)).listen(port, host, () => {
            logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
        });
    }, (error) => {
        logger.error('No se pudo preparar la base de datos', { type: 'application', event: 'startup_failed', code: error.code });
        process.exit(1);
    });
}

module.exports = { createCatalogServer };
