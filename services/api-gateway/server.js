const { createServer, ServerResponse } = require('node:http');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

function sendProxyError(res) {
    if (res.writableEnded) return;
    if (res.headersSent) {
        res.destroy();
        return;
    }
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ mensaje: 'El backend no está disponible' }));
}

function createGateway(backendUrl) {
    const app = express();
    const server = createServer(app);
    const backendRoot = new URL('/', backendUrl);

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.get('/health/ready', async (_req, res) => {
        try {
            const response = await fetch(backendRoot, {
                redirect: 'manual',
                signal: AbortSignal.timeout(2000)
            });
            await response.body?.cancel();
            if (response.ok) return res.json({ status: 'ready' });
        } catch {
            // Un fallo de conexión o un timeout deja el Gateway sin upstream.
        }
        res.status(503).json({ status: 'unavailable' });
    });

    const proxy = createProxyMiddleware({
        target: backendRoot.origin,
        on: {
            error(_error, _req, res) {
                if (res instanceof ServerResponse) sendProxyError(res);
            }
        }
    });

    // El proxy recibe la URL completa y el cuerpo original, incluido el polling de Socket.IO.
    app.use(proxy);
    app.use((_error, _req, res, _next) => sendProxyError(res));

    // Registrar el upgrade desde el arranque permite conexiones WebSocket directas.
    server.on('upgrade', (req, socket, head) => {
        const [path] = req.url.split('?');
        if (path === '/socket.io/' || path === '/socket.io') {
            proxy.upgrade(req, socket, head);
            return;
        }
        socket.destroy();
    });

    return server;
}

if (require.main === module) {
    const port = Number(process.env.GATEWAY_PORT || 3000);
    const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:3003';
    createGateway(backendUrl).listen(port, '127.0.0.1');
}

module.exports = { createGateway };
