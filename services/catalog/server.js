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

function createCatalogServer() {
    const { pool } = require('./config/db');
    const productosRoutes = require('./routes/productos.routes');
    const categoriasRoutes = require('./routes/categorias.routes');
    const app = express();
    const logAvailability = createAvailabilityLogger();
    app.use(httpLogger);
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'] }));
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
    app.use('/api/categorias', categoriasRoutes);
    app.use(notFound);
    app.use(errorHandler);

    return createServer(app);
}

if (require.main === module) {
    const port = Number(process.env.CATALOG_PORT || 3002);
    const host = process.env.CATALOG_HOST || '127.0.0.1';
    createCatalogServer().listen(port, host, () => {
        logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
    });
}

module.exports = { createCatalogServer };
