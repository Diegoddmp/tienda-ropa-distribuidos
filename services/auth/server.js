const { createServer } = require('node:http');
const { resolve } = require('node:path');
const express = require('express');
const cors = require('cors');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { authRoutes, health } = require('./routes/auth.routes');

function createAuthServer(pool = require('./config/db').pool) {
    const app = express();
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'] }));
    app.use(express.json());

    app.get('/health', health);
    app.get('/health/ready', async (_req, res) => {
        try {
            await pool.query({ text: 'SELECT NOW()', query_timeout: 1500 });
            res.json({ status: 'ready' });
        } catch {
            throw new AppError(503, 'La base de datos no está disponible');
        }
    });

    app.use('/api/auth', authRoutes);
    app.use(notFound);
    app.use(errorHandler);

    return createServer(app);
}

if (require.main === module) {
    require('dotenv').config({ path: process.env.AUTH_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
    const port = Number(process.env.AUTH_PORT || 3001);
    const host = process.env.AUTH_HOST || '127.0.0.1';
    createAuthServer().listen(port, host);
}

module.exports = { createAuthServer };
