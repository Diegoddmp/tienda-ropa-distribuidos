const { createServer, ServerResponse } = require('node:http');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

function allowFrontendOrigin(req, res) {
    const origin = req.headers.origin;
    if (origin === 'http://localhost:5173' || origin === 'http://localhost:5174') {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Vary', 'Origin');
}

function sendProxyError(req, res) {
    if (res.writableEnded) return;
    if (res.headersSent) {
        res.destroy();
        return;
    }
    allowFrontendOrigin(req, res);
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ mensaje: 'El backend no está disponible' }));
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
    if (!socket.connecting) return;

    const timer = setTimeout(() => {
        proxyRequest.destroy(new Error('Tiempo agotado al conectar con el servicio'));
    }, 4000);

    const clearConnectionTimer = () => {
        clearTimeout(timer);
        socket.off('connect', clearConnectionTimer);
        proxyRequest.off('close', clearConnectionTimer);
    };
    socket.once('connect', clearConnectionTimer);
    proxyRequest.once('close', clearConnectionTimer);
}

function createProxy(target) {
    return createProxyMiddleware({
        target,
        // Cada conexión consulta el destino actual tras un reinicio de Compose.
        agent: false,
        upgradeTimeout: 4000,
        on: {
            proxyReq: limitConnectionTime,
            error(_error, req, res) {
                if (res instanceof ServerResponse) sendProxyError(req, res);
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

function createGateway({ authUrl, catalogUrl, salesUrl }) {
    const app = express();
    const server = createServer(app);
    const authHealth = new URL('/health/ready', authUrl);
    const catalogHealth = new URL('/health/ready', catalogUrl);
    const salesHealth = new URL('/health/ready', salesUrl);
    const authProxy = createProxy(authHealth.origin);
    const catalogProxy = createProxy(catalogHealth.origin);
    const salesProxy = createProxy(salesHealth.origin);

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
        res.status(ready ? 200 : 503).json({
            status: ready ? 'ready' : 'unavailable',
            services: { auth, catalog, sales }
        });
    });

    // Elegir el destino sin desmontar prefijos ni consumir el cuerpo de la petición.
    app.use((req, res, next) => {
        const path = req.path.toLowerCase();
        if (matchesRoute(path, '/api/auth')) {
            return authProxy(req, res, next);
        }
        if (isSocketPath(req.path) || matchesRoute(path, '/api/pedidos') || matchesRoute(path, '/api/inventario')) {
            return salesProxy(req, res, next);
        }
        if (matchesRoute(path, '/api/productos') || matchesRoute(path, '/api/categorias')) {
            return catalogProxy(req, res, next);
        }
        next();
    });
    app.use((_error, req, res, _next) => sendProxyError(req, res));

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
    createGateway({ authUrl, catalogUrl, salesUrl }).listen(port, host);
}

module.exports = { createGateway };
