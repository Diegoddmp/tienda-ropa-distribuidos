const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { createGateway } = require('../services/api-gateway/server');
const { createMemoryServer } = require('../backend/test/support/memory-server.cjs');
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
    let backendAvailable = true;
    const backend = createServer(async (req, res) => {
        if (req.url === '/') {
            res.writeHead(backendAvailable ? 200 : 503).end();
            return;
        }

        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        if (req.url === '/api/pedidos' && req.method === 'POST') {
            purchaseAttempts++;
            req.socket.destroy();
            return;
        }

        res.writeHead(409, { 'Content-Type': 'application/json', 'X-Test-Upstream': 'original' });
        res.end(JSON.stringify({
            method: req.method,
            url: req.url,
            contentType: req.headers['content-type'],
            body: Buffer.concat(chunks).toString()
        }));
    });
    const gateway = createGateway(await listen(backend));
    try {
        const url = await listen(gateway);

        const health = await fetch(url + '/health');
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { status: 'ok' });
        const ready = await fetch(url + '/health/ready');
        assert.equal(ready.status, 200);
        assert.deepEqual(await ready.json(), { status: 'ready' });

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
        assert.equal(purchase.status, 502);
        assert.equal(typeof (await purchase.json()).mensaje, 'string');
        assert.equal(purchaseAttempts, 1);

        backendAvailable = false;
        const unavailable = await fetch(url + '/health/ready');
        assert.equal(unavailable.status, 503);
        assert.deepEqual(await unavailable.json(), { status: 'unavailable' });
        assert.equal((await fetch(url + '/health')).status, 200);
    } finally {
        await close(gateway);
        await close(backend);
    }
});

test('Gateway transporta polling, upgrade, reconexión y eventos de ventas en memoria', { timeout: 15000 }, async t => {
    const backend = await createMemoryServer();
    const gateway = createGateway(backend.url);
    const clients = [];
    const waitForEvent = (emitter, event) => once(emitter, event, { signal: t.signal });
    try {
        const url = await listen(gateway);
        for (const transport of ['websocket', 'polling']) {
            const socket = io(url, { autoConnect: false, transports: [transport], reconnectionDelay: 50 });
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

        const upgraded = io(url, { autoConnect: false });
        clients.push(upgraded);
        const connected = waitForEvent(upgraded, 'connect');
        upgraded.connect();
        await connected;
        if (upgraded.io.engine.transport.name !== 'websocket') await waitForEvent(upgraded.io.engine, 'upgrade');
        assert.equal(upgraded.io.engine.transport.name, 'websocket');

        const request = (path, method, body) => fetch(url + '/api' + path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const adjustmentEvents = clients.map(socket => waitForEvent(socket, 'inventory:update'));
        assert.equal((await request('/inventario/variante/1', 'PATCH', { stock: 4 })).status, 200);
        await Promise.all(adjustmentEvents);

        const orderEvents = clients.map(socket => waitForEvent(socket, 'order:new'));
        const stockEvents = clients.map(socket => waitForEvent(socket, 'inventory:update'));
        const purchase = await request('/pedidos', 'POST', {
            nombre_cliente: 'Compra en memoria',
            items: [{ variante_id: 1, cantidad: 1 }]
        });
        assert.equal(purchase.status, 201);
        const { pedido, detalles } = await purchase.json();
        for (const [event] of await Promise.all(orderEvents)) assert.deepEqual(event, { pedido, detalles });
        await Promise.all(stockEvents);
        assert.equal(backend.state.stock, 3);

        const stateEvents = clients.map(socket => waitForEvent(socket, 'order:status'));
        const updated = await request('/pedidos/' + pedido.id + '/estado', 'PATCH', { estado: 'enviado' });
        assert.equal(updated.status, 200);
        for (const [event] of await Promise.all(stateEvents)) assert.equal(event.estado, 'enviado');
    } finally {
        clients.forEach(socket => socket.disconnect());
        await backend.close();
        await close(gateway);
    }
});
