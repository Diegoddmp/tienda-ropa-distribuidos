const { createServer } = require('node:http');
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.SALES_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const express = require('express');
const cors = require('cors');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { logger, createAvailabilityLogger } = require('./lib/logger');
const { httpLogger } = require('./lib/http-logger');
const { requestIdMiddleware } = require('./lib/request-context');
const { Server } = require('socket.io');
const configurarPedidosSocket = require('./sockets/pedidosSocket');
const { migrarAlIniciar } = require('./lib/migrate');

function createSalesServer() {
    const { pool } = require('./config/db');
    const pedidosRoutes = require('./routes/pedidos.routes');
    const inventarioRoutes = require('./routes/inventario.routes');
    const pagosRoutes = require('./routes/pagos.routes');
    const internalRoutes = require('./routes/internal.routes');
    const origins = ['http://localhost:5173', 'http://localhost:5174'];
    const app = express();
    const logAvailability = createAvailabilityLogger();
    app.use(requestIdMiddleware());
    app.use(httpLogger);
    app.use(cors({ origin: origins, exposedHeaders: ['X-Request-ID'] }));
    app.use(express.json());

    const server = createServer(app);
    const io = new Server(server, { cors: { origin: origins, methods: ['GET', 'POST'] } });
    io.engine.use((req, res, next) => {
        if (req._query?.transport !== 'polling') return next();
        return httpLogger(req, res, next);
    });
    app.set('io', io);
    configurarPedidosSocket(io);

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

    app.use('/api/pedidos', pedidosRoutes);
    app.use('/api/inventario', inventarioRoutes);
    app.use('/api/pagos', pagosRoutes);
    app.use('/internal', internalRoutes);
    app.use(notFound);
    app.use(errorHandler);

    return { server, io };
}

if (require.main === module) {
    const port = Number(process.env.SALES_PORT || 3003);
    const host = process.env.SALES_HOST || '127.0.0.1';
    require('./lib/auth').secretoJwt();
    require('./lib/internal').tokenInterno();
    const { pool } = require('./config/db');
    // Primero se aplican las migraciones pendientes de sales_db; luego se aceptan peticiones.
    migrarAlIniciar(pool, resolve(__dirname, 'migrations'), logger).then(() => {
        const { server } = createSalesServer();
        server.listen(port, host, () => {
            logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
        });
    }, (error) => {
        logger.error('No se pudo preparar la base de datos', { type: 'application', event: 'startup_failed', code: error.code });
        process.exit(1);
    });
}

module.exports = { createSalesServer };
