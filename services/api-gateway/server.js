const { createServer, ServerResponse } = require('node:http');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

function sendProxyError(req, res) {
    if (res.writableEnded) return;
    if (res.headersSent) {
        res.destroy();
        return;
    }
    const origin = req.headers.origin;
    if (origin === 'http://localhost:5173' || origin === 'http://localhost:5174') {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' });
    res.end(JSON.stringify({ mensaje: 'El backend no está disponible' }));
}

async function checkDestination(url) {
    try {
        const response = await fetch(url, {
            redirect: 'manual',
            signal: AbortSignal.timeout(2500)
        });
        await response.body?.cancel();
        return response.ok ? 'ready' : 'unavailable';
    } catch {
        return 'unavailable';
    }
}

function createProxy(target) {
    return createProxyMiddleware({
        target,
        on: {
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

function createGateway({ backendUrl, salesUrl }) {
    const app = express();
    const server = createServer(app);
    const backendRoot = new URL('/', backendUrl);
    const salesHealth = new URL('/health/ready', salesUrl);
    const catalogProxy = createProxy(backendRoot.origin);
    const salesProxy = createProxy(salesHealth.origin);

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.get('/health/ready', async (_req, res) => {
        const [monolith, sales] = await Promise.all([
            checkDestination(backendRoot),
            checkDestination(salesHealth)
        ]);
        const ready = monolith === 'ready' && sales === 'ready';
        res.status(ready ? 200 : 503).json({
            status: ready ? 'ready' : 'unavailable',
            services: { monolith, sales }
        });
    });

    // Elegir el destino sin desmontar prefijos ni consumir el cuerpo de la petición.
    app.use((req, res, next) => {
        const path = req.path.toLowerCase();
        if (isSocketPath(req.path) || matchesRoute(path, '/api/pedidos') || matchesRoute(path, '/api/inventario')) {
            return salesProxy(req, res, next);
        }
        if (path === '/' || matchesRoute(path, '/api/productos') || matchesRoute(path, '/api/categorias')) {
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
    const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:3004';
    const salesUrl = process.env.SALES_URL || 'http://127.0.0.1:3003';
    createGateway({ backendUrl, salesUrl }).listen(port, '127.0.0.1');
}

module.exports = { createGateway };
