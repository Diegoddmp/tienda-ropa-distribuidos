const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { createGateway } = require('../services/api-gateway/server');
const { createAuthServer } = require('../services/auth/server');
const { assertHttpError } = require('./assert-http-error.cjs');
const { createMemoryServer } = require('../tests/support/memory-server.cjs');
const { tokens, authHeader } = require('./test-tokens.cjs');
const { io } = require('../client/node_modules/socket.io-client');

async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
}

function close(server) {
    return new Promise(resolve => server.close(resolve));
}

test('Gateway conserva el contrato HTTP y no reintenta una compra interrumpida', { timeout: 10000 }, async () => {
    let purchaseAttempts = 0;
    const catalog = createServer(async (req, res) => {
        if (req.url === '/health/ready') {
            res.writeHead(200).end();
            return;
        }

        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        res.writeHead(409, { 'Content-Type': 'application/json', 'X-Test-Upstream': 'original' });
        res.end(JSON.stringify({
            method: req.method,
            url: req.url,
            contentType: req.headers['content-type'],
            body: Buffer.concat(chunks).toString()
        }));
    });
    const sales = createServer(async (req, res) => {
        if (req.url === '/api/pedidos' && req.method === 'POST') {
            for await (const _chunk of req) { /* Simula el fallo después de recibir la compra. */ }
            purchaseAttempts++;
            req.socket.destroy();
            return;
        }
        res.writeHead(200, { 'X-Test-Upstream': 'sales' }).end();
    });
    // Tiempo real: servicio propio. /socket.io/ ya no va a Sales.
    const realtime = createServer((_req, res) => res.writeHead(200, { 'X-Test-Upstream': 'realtime' }).end());
    const auth = createAuthServer({ query: async () => {} });
    const gateway = createGateway({
        authUrl: await listen(auth),
        catalogUrl: await listen(catalog),
        salesUrl: await listen(sales),
        realtimeUrl: await listen(realtime)
    });
    try {
        const url = await listen(gateway);

        const health = await fetch(url + '/health');
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { status: 'ok' });
        const ready = await fetch(url + '/health/ready');
        assert.equal(ready.status, 200);
        assert.deepEqual(await ready.json(), {
            status: 'ready',
            services: { auth: 'ready', catalog: 'ready', sales: 'ready' }
        });

        const originalRoot = await fetch(url + '/', { headers: { Origin: 'http://localhost:5173' } });
        assert.equal(originalRoot.status, 200);
        assert.equal(originalRoot.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        assert.deepEqual(await originalRoot.json(), { mensaje: 'API de Tienda Virtual funcionando' });
        const preflight = await fetch(url + '/', {
            method: 'OPTIONS',
            headers: {
                Origin: 'http://localhost:5173',
                'Access-Control-Request-Method': 'GET',
                'Access-Control-Request-Headers': 'content-type'
            }
        });
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get('access-control-allow-headers'), 'content-type');

        const route = '/api/productos/15?campo=talla%20M&campo=color';
        for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
            const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? '{ "stock": 5 }' : undefined;
            const response = await fetch(url + route, {
                method,
                body,
                headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }
            });
            assert.equal(response.status, 409);
            assert.equal(response.headers.get('x-test-upstream'), 'original');
            assert.deepEqual(await response.json(), {
                method,
                url: route,
                ...(body === undefined ? {} : { contentType: 'application/json' }),
                body: body ?? ''
            });
        }

        const purchase = await fetch(url + '/api/pedidos', { method: 'POST', body: '{}' });
        await assertHttpError(purchase, 502);
        assert.equal(purchaseAttempts, 1);

        for (const path of ['/api/pedidos/1', '/api/inventario']) {
            const response = await fetch(url + path);
            assert.equal(response.headers.get('x-test-upstream'), 'sales');
        }
        const socketPolling = await fetch(url + '/socket.io/?EIO=4&transport=polling');
        assert.equal(socketPolling.headers.get('x-test-upstream'), 'realtime', 'Socket.IO va al servicio Realtime');
        assert.equal((await fetch(url + '/api/pedidos-extra')).status, 404);

        await close(sales);
        const unavailable = await fetch(url + '/health/ready');
        assert.equal(unavailable.status, 503);
        assert.deepEqual((await assertHttpError(unavailable, 503)).services,
            { auth: 'ready', catalog: 'ready', sales: 'unavailable' });
        assert.equal((await fetch(url + '/health')).status, 200);
        assert.equal((await fetch(url + '/api/productos')).headers.get('x-test-upstream'), 'original');
        const salesUnavailable = await fetch(url + '/api/pedidos', {
            headers: { Origin: 'http://localhost:5173' }
        });
        assert.equal(salesUnavailable.status, 502);
        assert.equal(salesUnavailable.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        await assertHttpError(salesUnavailable, 502);

        await close(catalog);
        const independentRoot = await fetch(url + '/');
        assert.equal(independentRoot.status, 200);
        assert.deepEqual(await independentRoot.json(), { mensaje: 'API de Tienda Virtual funcionando' });
    } finally {
        await close(gateway);
        await close(auth);
        await close(realtime);
        if (sales.listening) await close(sales);
        if (catalog.listening) await close(catalog);
    }
});

test('Gateway transporta polling, upgrade, reconexión y eventos de ventas (Sales → bus → Realtime)', { timeout: 15000 }, async t => {
    const sales = await createMemoryServer();
    const gateway = createGateway({
        authUrl: 'http://127.0.0.1:1',
        catalogUrl: 'http://127.0.0.1:1',
        salesUrl: sales.url,
        realtimeUrl: sales.url
    });
    const clients = [];
    const waitForEvent = (emitter, event) => once(emitter, event, { signal: t.signal });
    try {
        const url = await listen(gateway);
        for (const transport of ['websocket', 'polling']) {
            const socket = io(url, { autoConnect: false, transports: [transport], reconnectionDelay: 50, auth: { token: tokens.admin } });
            clients.push(socket);
            const connected = waitForEvent(socket, 'connect');
            socket.connect();
            await connected;
            const originalId = socket.id;
            const reconnected = waitForEvent(socket, 'connect');
            socket.io.engine.close();
            await reconnected;
            assert.notEqual(socket.id, originalId);
        }

        const upgraded = io(url, { autoConnect: false, auth: { token: tokens.admin } });
        clients.push(upgraded);
        const connected = waitForEvent(upgraded, 'connect');
        upgraded.connect();
        await connected;
        if (upgraded.io.engine.transport.name !== 'websocket') await waitForEvent(upgraded.io.engine, 'upgrade');
        assert.equal(upgraded.io.engine.transport.name, 'websocket');

        const request = (path, method, body) => fetch(url + '/api' + path, {
            method,
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...authHeader('admin') },
            body: JSON.stringify(body)
        });
        const adjustmentEvents = clients.map(socket => waitForEvent(socket, 'inventory:update'));
        assert.equal((await request('/inventario/variante/1', 'PATCH', { stock: 4 })).status, 200);
        await Promise.all(adjustmentEvents);

        const orderEvents = clients.map(socket => waitForEvent(socket, 'order:new'));
        const stockEvents = clients.map(socket => waitForEvent(socket, 'inventory:update'));
        const purchase = await request('/pagos/checkout', 'POST', {
            entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: { numero: '4242424242424242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' },
            nombre_cliente: 'Compra en memoria',
            items: [{ variante_id: 1, cantidad: 1 }]
        });
        assert.equal(purchase.status, 201);
        const { pedido, detalles } = await purchase.json();
        for (const [event] of await Promise.all(orderEvents)) assert.deepEqual(event, { pedido, detalles });
        await Promise.all(stockEvents);
        assert.equal(sales.state.stock, 3);

        const stateEvents = clients.map(socket => waitForEvent(socket, 'order:status'));
        const updated = await request('/pedidos/' + pedido.id + '/estado', 'PATCH', { estado: 'preparando' });
        assert.equal(updated.status, 200);
        for (const [event] of await Promise.all(stateEvents)) assert.equal(event.estado, 'preparando');

        const readiness = await fetch(url + '/health/ready');
        assert.equal(readiness.status, 503);
        assert.deepEqual((await assertHttpError(readiness, 503)).services,
            { auth: 'unavailable', catalog: 'unavailable', sales: 'ready' });
    } finally {
        clients.forEach(socket => socket.disconnect());
        await sales.close();
        await close(gateway);
    }
});

test('Auth distingue la salud del proceso y la conexión a PostgreSQL', { timeout: 10000 }, async () => {
    const queries = [];
    let databaseReady = true;
    const auth = createAuthServer({
        async query(options) {
            queries.push(options.text);
            if (!databaseReady) throw new Error('Conexión de prueba no disponible');
        }
    });
    try {
        const url = await listen(auth);
        const health = await fetch(url + '/health');
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { status: 'ok' });
        assert.deepEqual(queries, []);
        const ready = await fetch(url + '/health/ready');
        assert.equal(ready.status, 200);
        assert.deepEqual(await ready.json(), { status: 'ready' });
        databaseReady = false;
        const unavailable = await fetch(url + '/health/ready');
        assert.equal(unavailable.status, 503);
        await assertHttpError(unavailable, 503);
        assert.equal((await fetch(url + '/health')).status, 200);
        assert.deepEqual(queries, ['SELECT NOW()', 'SELECT NOW()']);
    } finally {
        await close(auth);
    }
});

test('Gateway enruta /api/auth y mantiene Catalog y Sales disponibles sin Auth', { timeout: 10000 }, async () => {
    const auth = createAuthServer({ query: async () => {} });
    const authRequests = [];
    auth.prependListener('request', req => authRequests.push(req.url));
    const catalog = createServer((_req, res) => res.end('catalog'));
    const sales = createServer((_req, res) => res.end('sales'));
    const gateway = createGateway({
        authUrl: await listen(auth),
        catalogUrl: await listen(catalog),
        salesUrl: await listen(sales)
    });
    try {
        const url = await listen(gateway);
        const response = await fetch(url + '/api/auth/health', {
            headers: { Origin: 'http://localhost:5173' }
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        assert.deepEqual(await response.json(), { status: 'ok' });

        for (const path of ['/api/auth', '/api/auth/otra/subruta?vista=1', '/api/auth-extra']) {
            assert.equal((await fetch(url + path)).status, 404);
        }
        assert.deepEqual(authRequests, ['/api/auth/health', '/api/auth', '/api/auth/otra/subruta?vista=1']);

        const ready = await fetch(url + '/health/ready');
        assert.equal(ready.status, 200);
        assert.deepEqual(await ready.json(), {
            status: 'ready',
            services: { auth: 'ready', catalog: 'ready', sales: 'ready' }
        });

        await close(auth);
        const unavailable = await fetch(url + '/health/ready');
        assert.equal(unavailable.status, 503);
        assert.deepEqual((await assertHttpError(unavailable, 503)).services,
            { auth: 'unavailable', catalog: 'ready', sales: 'ready' });
        const authUnavailable = await fetch(url + '/api/auth/health');
        assert.equal(authUnavailable.status, 502);
        await assertHttpError(authUnavailable, 502);
        for (const path of ['/api/productos', '/api/categorias', '/api/pedidos', '/api/inventario']) {
            const response = await fetch(url + path);
            assert.equal(response.status, 200);
            assert.equal(await response.text(), ['/api/productos', '/api/categorias'].includes(path) ? 'catalog' : 'sales');
        }
    } finally {
        await close(gateway);
        if (auth.listening) await close(auth);
        await close(catalog);
        await close(sales);
    }
});

test('Gateway devuelve 504 cuando un destino conectado no responde y 404 para una ruta inexistente', { timeout: 5000 }, async () => {
    const slow = createServer(() => {});
    const unreachable = 'http://127.0.0.1:1';
    const gateway = createGateway({
        authUrl: unreachable,
        catalogUrl: await listen(slow),
        salesUrl: unreachable,
        responseTimeout: 100
    });
    try {
        const url = await listen(gateway);
        await assertHttpError(await fetch(url + '/api/productos'), 504);
        await assertHttpError(await fetch(url + '/ruta-no-publicada'), 404);
        // Los logs no se publican en la API de la tienda: solo en la consola de administración.
        await assertHttpError(await fetch(url + '/api/logs'), 404);
        await assertHttpError(await fetch(url + '/api/logs/resumen'), 404);
    } finally {
        await close(gateway);
        await close(slow);
    }
});
