const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtempSync, readFileSync, readdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { gunzipSync } = require('node:zlib');
const { setTimeout: delay } = require('node:timers/promises');
const { assertHttpError } = require('./assert-http-error.cjs');

const logRoot = mkdtempSync(join(tmpdir(), 'tienda-test-logs-'));
process.env.LOG_DIR = logRoot;
process.env.LOG_LEVEL = 'debug';
process.env.LOG_HTTP_HEALTH = 'false';
process.env.LOG_HTTP_SOCKET = 'false';
// Después de LOG_DIR: este módulo carga el logger de Auth.
const { tokens, authHeader } = require('./test-tokens.cjs');

const { createAuthServer } = require('../services/auth/server');
const { createGateway } = require('../services/api-gateway/server');
const { createMemoryServer } = require('../tests/support/memory-server.cjs');

function readLogs(service, type = 'application') {
    const path = join(logRoot, service);
    return readdirSync(path).filter(file => file.startsWith(type + '-') && file.endsWith('.log'))
        .flatMap(file => readFileSync(join(path, file), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
}

function readLogsSiExisten(service) {
    try { return readLogs(service); } catch { return []; }
}

async function waitFor(label, inspect) {
    for (let i = 0; i < 100; i++) {
        const result = inspect();
        if (result) return result;
        await delay(20);
    }
    assert.fail('No se encontró ' + label);
}

test('Morgan, Winston y el middleware registran contexto seguro en el servicio correcto', { timeout: 10000 }, async () => {
    let canConnect = true;
    const auth = createAuthServer({
        async query() {
            if (!canConnect) throw new Error('LOG_SENTINEL_DB password=ficticio SELECT');
        }
    });
    auth.listen(0, '127.0.0.1');
    await once(auth, 'listening');
    const authUrl = 'http://127.0.0.1:' + auth.address().port;
    const sales = await createMemoryServer();
    try {
        assert.equal((await fetch(authUrl + '/health/ready')).status, 200);
        canConnect = false;
        await assertHttpError(await fetch(authUrl + '/health/ready'), 503);
        await assertHttpError(await fetch(authUrl + '/health/ready'), 503);
        const headers = {
            'Content-Type': 'application/json',
            Authorization: 'Bearer LOG_SENTINEL_AUTHORIZATION',
            Cookie: 'session=LOG_SENTINEL_COOKIE'
        };
        const secretPath = '/api/auth/LOG_SENTINEL_PATH?token=LOG_SENTINEL_QUERY';
        await assertHttpError(await fetch(authUrl + secretPath, { headers }), 404);

        // Sales necesita un JWT real; se comprueba más abajo que tampoco aparezca en los logs.
        const request = (path, method, body) => fetch(sales.url + path, {
            method, headers: { ...headers, 'Idempotency-Key': randomUUID(), ...authHeader('admin') }, body: JSON.stringify(body)
        });
        const purchase = { entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: { numero: '4242424242424242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' }, nombre_cliente: 'LOG_SENTINEL_NAME', items: [{ variante_id: 1, cantidad: 9 }] };
        await assertHttpError(await request('/api/pagos/checkout', 'POST', purchase), 409);
        purchase.items[0].cantidad = 1;
        assert.equal((await request('/api/pagos/checkout', 'POST', purchase)).status, 201);
        sales.state.failCommit = true;
        await assertHttpError(await request('/api/inventario/variante/1', 'PATCH', {
            stock: 2, motivo: 'LOG_SENTINEL_BODY'
        }), 500);
        const polling = sales.url + '/socket.io/?EIO=4&transport=polling&token=LOG_SENTINEL_SOCKET';
        await (await fetch(polling)).text();

        const authLogs = await waitFor('registro HTTP de Auth', () => {
            const entries = readLogs('auth');
            return entries.some(e => e.event === 'request_completed') && entries;
        });
        const salesLogs = await waitFor('registro HTTP de Sales', () => {
            const entries = readLogs('sales');
            return entries.some(e => e.event === 'request_completed' && e.status === 500) && entries;
        });
        assert.equal(authLogs.filter(e => e.event === 'dependency_unavailable').length, 1);
        assert.ok(authLogs.filter(e => e.type === 'http').every(e => e.path === '/[sin-ruta]'));
        // Socket.IO vive en el servicio Realtime: Sales no registra /socket.io/, y Realtime solo si se habilita.
        assert.ok(!salesLogs.some(e => e.type === 'http' && e.path === '/socket.io/'));
        assert.ok(!readLogsSiExisten('realtime').some(e => e.type === 'http' && e.path === '/socket.io/'));
        assert.ok(salesLogs.some(e => e.event === 'stock_insufficient' && e.level === 'warn' && e.status === 409));
        assert.ok(salesLogs.some(e => e.event === 'payment_approved' && e.level === 'info'));
        assert.ok(salesLogs.some(e => e.event === 'transaction_rolled_back' && e.level === 'debug'));
        assert.ok(salesLogs.some(e => e.event === 'request_completed' && e.status === 201 &&
            e.path === '/api/pagos/checkout' && e.method === 'POST' && e.durationMs >= 0));
        assert.ok(salesLogs.some(e => e.event === 'request_completed' && e.path === '/api/inventario/variante/:id'));
        const errorFile = await waitFor('archivo de errores de Sales', () => {
            const entries = readLogs('sales', 'error');
            return entries.some(e => e.event === 'transaction_failed') && entries;
        });
        assert.equal(errorFile.filter(e => e.event === 'transaction_failed').length, 1);
        assert.ok(errorFile.every(e => e.level === 'error'));

        process.env.LOG_HTTP_HEALTH = 'true';
        process.env.LOG_HTTP_SOCKET = 'true';
        await fetch(authUrl + '/health');
        await (await fetch(polling)).text();
        await waitFor('registro de salud habilitado', () => readLogs('auth').some(e => e.type === 'http' && e.path === '/health'));
        await waitFor('registro de polling habilitado', () => readLogs('realtime').some(e => e.type === 'http' && e.path === '/socket.io/'));

        for (const service of ['auth', 'sales', 'realtime']) {
            const entries = readLogs(service);
            assert.ok(entries.every(e => e.service === service && e.timestamp === new Date(e.timestamp).toISOString()));
            assert.doesNotMatch(JSON.stringify(entries), /LOG_SENTINEL|password=ficticio|\bSELECT\b|Error: /);
            assert.ok(!JSON.stringify(entries).includes(tokens.admin), 'el JWT no se registra en los logs');
        }
    } finally {
        await sales.close();
        await new Promise(resolve => auth.close(resolve));
        process.env.LOG_HTTP_HEALTH = 'false';
        process.env.LOG_HTTP_SOCKET = 'false';
    }
});

test('Gateway registra una sola vez el fallo del proxy en una ruta de salud', { timeout: 5000 }, async () => {
    const unreachable = 'http://127.0.0.1:1';
    const gateway = createGateway({ authUrl: unreachable, catalogUrl: unreachable, salesUrl: unreachable });
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    try {
        const url = 'http://127.0.0.1:' + gateway.address().port;
        await assertHttpError(await fetch(url + '/api/auth/health'), 502);
        const logs = await waitFor('fallo de Auth en Gateway', () => {
            const entries = readLogs('api-gateway', 'error');
            return entries.some(e => e.event === 'upstream_unavailable') && entries;
        });
        assert.equal(logs.filter(e => e.event === 'upstream_unavailable').length, 1);
        assert.ok(logs.some(e => e.upstream === 'auth' && e.path === '/api/auth/health' && e.status === 502));
        assert.ok(!readLogs('api-gateway').some(e => e.type === 'http'));
    } finally {
        await new Promise(resolve => gateway.close(resolve));
    }
});

test('El cambio de día UTC rota y comprime el archivo y el resumen cuenta cada error una vez', { timeout: 6000 }, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-01T23:59:59Z') });
    const { logger } = require('../services/catalog/src/config/logger');
    try {
        const general = logger.transports[1];
        assert.equal(general.options.maxSize, '10m');
        assert.equal(general.options.maxFiles, '14d');
        logger.info('Primera fecha', { type: 'application', event: 'rotation_probe' });
        await waitFor('primera fecha', () => readLogs('catalog').some(e => e.event === 'rotation_probe'));

        const archived = once(general, 'archive', { signal: AbortSignal.timeout(4000) });
        t.mock.timers.setTime(Date.parse('2026-09-02T00:00:01Z'));
        logger.error('Segunda fecha', { type: 'application', event: 'rotation_probe' });
        const [archive] = await archived;
        assert.match(archive, /application-2026-09-01\.log\.gz$/);
        assert.match(gunzipSync(readFileSync(archive)).toString('utf8'), /Primera fecha/);
        await waitFor('segunda fecha', () => readLogs('catalog', 'error').some(e => e.event === 'rotation_probe'));
        assert.ok(readdirSync(join(logRoot, 'catalog')).includes('application-2026-09-02.log'));

        const report = spawnSync(process.execPath, [join(__dirname, 'resumen-logs.cjs'), join(logRoot, 'catalog')], { encoding: 'utf8' });
        assert.equal(report.status, 0);
        assert.deepEqual(JSON.parse(report.stdout), {
            levels: { error: 1, warn: 0, info: 1, http: 0, debug: 0 }, omitted: 0
        });
    } finally {
        logger.close();
        t.mock.timers.reset();
    }
});

test('LOG_LEVEL controla el nivel mínimo en la salida de consola', () => {
    const script = [
        "const { logger } = require('./services/api-gateway/src/config/logger');",
        "logger.debug('Depuración'); logger.http('Solicitud'); logger.info('Inicio');",
        "logger.warn('Advertencia'); logger.error('Error');"
    ].join('\n');
    const result = spawnSync(process.execPath, ['-e', script], {
        cwd: join(__dirname, '..'),
        env: { ...process.env, LOG_DIR: logRoot, LOG_LEVEL: 'warn' },
        encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    const records = result.stdout.trim().split('\n').map(JSON.parse);
    assert.deepEqual(records.map(record => record.level), ['warn', 'error']);
});
