const { createServer, ServerResponse } = require('node:http');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { logger, createAvailabilityLogger } = require('./lib/logger');
const { httpLogger } = require('./lib/http-logger');
const { requestIdMiddleware } = require('./lib/request-context');

function allowFrontendOrigin(req, res) {
    const origin = req.headers.origin;
    if (origin === 'http://localhost:5173' || origin === 'http://localhost:5174') {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Expose-Headers', 'X-Request-ID');
    }
    res.setHeader('Vary', 'Origin');
}

function handleGatewayError(error, req, res, next) {
    if (!res.headersSent && !res.destroyed) allowFrontendOrigin(req, res);
    errorHandler(error, req, res, next);
}

async function checkDestination(url) {
    try {
        const response = await fetch(url, {
            redirect: 'manual',
            signal: AbortSignal.timeout(2500),
            headers: { Connection: 'close' }
        });
        await response.body?.cancel();
        return response.ok ? 'ready' : 'unavailable';
    } catch {
        return 'unavailable';
    }
}

function limitConnectionTime(proxyRequest) {
    const socket = proxyRequest.socket;
    if (!socket?.connecting) return;

    const timer = setTimeout(() => {
        proxyRequest.destroy(new AppError(504));
    }, 4000);

    const clearConnectionTimer = () => {
        clearTimeout(timer);
        socket.off('connect', clearConnectionTimer);
        proxyRequest.off('close', clearConnectionTimer);
    };
    socket.once('connect', clearConnectionTimer);
    proxyRequest.once('close', clearConnectionTimer);
}

function createProxy(target, responseTimeout, upstream) {
    return createProxyMiddleware({
        target,
        // Cada conexión consulta el destino actual tras un reinicio de Compose.
        agent: false,
        upgradeTimeout: 4000,
        on: {
            proxyReq(proxyRequest, req) {
                limitConnectionTime(proxyRequest);
                // El polling de Socket.IO mantiene abierta la petición cuando no hay eventos.
                if (!isSocketPath(req.path)) {
                    proxyRequest.setTimeout(responseTimeout, () => proxyRequest.destroy(new AppError(504)));
                }
            },
            error(error, req, res) {
                const status = error.status === 504 || error.code === 'ETIMEDOUT' ? 504 : 502;
                if (!(res instanceof ServerResponse)) {
                    logger.error('Falló la conexión WebSocket al servicio', {
                        type: 'error', event: status === 504 ? 'upstream_timeout' : 'upstream_unavailable',
                        upstream, path: '/socket.io/'
                    });
                    return;
                }
                res.locals.upstream = upstream;
                handleGatewayError(new AppError(status), req, res);
            }
        }
    });
}

function matchesRoute(path, prefix) {
    return path === prefix || path.startsWith(prefix + '/');
}

function isSocketPath(path) {
    return path === '/socket.io/' || path === '/socket.io';
}

function createGateway({ authUrl, catalogUrl, salesUrl, observabilityUrl, responseTimeout = 15000 }) {
    const app = express();
    const logAvailability = createAvailabilityLogger();
    // Cada petición externa recibe un Request ID nuevo generado aquí (no se confía en el del navegador).
    app.use(requestIdMiddleware({ confiarEntrante: false }));
    app.use(httpLogger);
    const server = createServer(app);
    const authHealth = new URL('/health/ready', authUrl);
    const catalogHealth = new URL('/health/ready', catalogUrl);
    const salesHealth = new URL('/health/ready', salesUrl);
    const authProxy = createProxy(authHealth.origin, responseTimeout, 'auth');
    const catalogProxy = createProxy(catalogHealth.origin, responseTimeout, 'catalog');
    const salesProxy = createProxy(salesHealth.origin, responseTimeout, 'sales');
    // Observabilidad es opcional: si no está configurada, /api/logs responde 404.
    const observabilityProxy = observabilityUrl
        ? createProxy(new URL('/health/ready', observabilityUrl).origin, responseTimeout, 'observability')
        : null;

    app.get('/', (req, res) => {
        allowFrontendOrigin(req, res);
        res.json({ mensaje: 'API de Tienda Virtual funcionando' });
    });

    app.options('/', (req, res) => {
        allowFrontendOrigin(req, res);
        res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE');
        res.vary('Access-Control-Request-Headers');
        const requestedHeaders = req.headers['access-control-request-headers'];
        if (requestedHeaders) res.setHeader('Access-Control-Allow-Headers', requestedHeaders);
        res.status(204).set('Content-Length', '0').end();
    });

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.get('/health/ready', async (_req, res) => {
        const [auth, catalog, sales] = await Promise.all([
            checkDestination(authHealth),
            checkDestination(catalogHealth),
            checkDestination(salesHealth)
        ]);
        const ready = auth === 'ready' && catalog === 'ready' && sales === 'ready';
        const services = { auth, catalog, sales };
        for (const [dependency, status] of Object.entries(services)) {
            logAvailability(dependency, status === 'ready');
        }
        if (!ready) throw new AppError(503, 'Uno o más servicios no están disponibles', { services });
        res.json({ status: 'ready', services });
    });

    // Elegir el destino sin desmontar prefijos ni consumir el cuerpo de la petición.
    app.use((req, res, next) => {
        const path = req.path.toLowerCase();
        if (matchesRoute(path, '/api/auth')) {
            return authProxy(req, res, next);
        }
        if (isSocketPath(req.path) || matchesRoute(path, '/api/pedidos') || matchesRoute(path, '/api/inventario') ||
            matchesRoute(path, '/api/pagos')) {
            return salesProxy(req, res, next);
        }
        if (matchesRoute(path, '/api/productos') || matchesRoute(path, '/api/categorias')) {
            return catalogProxy(req, res, next);
        }
        if (observabilityProxy && matchesRoute(path, '/api/logs')) {
            return observabilityProxy(req, res, next);
        }
        next();
    });
    app.use(notFound);
    app.use(handleGatewayError);

    // Registrar el upgrade desde el arranque permite conexiones WebSocket directas.
    server.on('upgrade', (req, socket, head) => {
        const [path] = req.url.split('?');
        if (isSocketPath(path)) {
            salesProxy.upgrade(req, socket, head);
            return;
        }
        socket.destroy();
    });

    return server;
}

if (require.main === module) {
    const port = Number(process.env.GATEWAY_PORT || 3000);
    const host = process.env.GATEWAY_HOST || '127.0.0.1';
    const authUrl = process.env.AUTH_URL || 'http://127.0.0.1:3001';
    const catalogUrl = process.env.CATALOG_URL || 'http://127.0.0.1:3002';
    const salesUrl = process.env.SALES_URL || 'http://127.0.0.1:3003';
    const observabilityUrl = process.env.OBSERVABILITY_URL || undefined;
    createGateway({ authUrl, catalogUrl, salesUrl, observabilityUrl }).listen(port, host, () => {
        logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
    });
}

module.exports = { createGateway };
