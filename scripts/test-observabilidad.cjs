// Pruebas del servicio de observabilidad y del Request ID.
// Usa archivos de log temporales (activos, rotados y .gz), sin Docker ni datos reales.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync, symlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { once } = require('node:events');
const { authHeader } = require('./test-tokens.cjs');
const { assertHttpError } = require('./assert-http-error.cjs');
const { createObservabilityServer } = require('../services/observability/server');
const { FileLogStore } = require('../services/observability/src/repositories/FileLogStore');
const { fuentesDesdeEntorno } = require('../services/observability/src/infrastructure/files/logSources');
const { requestIdMiddleware, requestIdValido } = require('../packages/shared');

const hoy = new Date().toISOString().slice(0, 10);
const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const linea = (o) => JSON.stringify(o) + '\n';
const ts = (msAtras) => new Date(Date.now() - msAtras).toISOString();

function crearLogs() {
    const raiz = mkdtempSync(join(tmpdir(), 'tienda-obs-'));
    const gw = join(raiz, 'gateway', 'api-gateway');
    const sales = join(raiz, 'sales', 'sales');
    mkdirSync(gw, { recursive: true });
    mkdirSync(sales, { recursive: true });
    const rid = '11111111-2222-4333-8444-555555555555';
    writeFileSync(join(gw, `application-${hoy}.log`),
        linea({ timestamp: ts(5000), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'POST', path: '/api/pagos/checkout', status: 201, durationMs: 40, requestId: rid }) +
        linea({ timestamp: ts(4000), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/api/productos', status: 200, durationMs: 10 }) +
        linea({ timestamp: ts(3000), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/api/pedidos/:id', status: 404, durationMs: 5 }) +
        linea({ timestamp: ts(2500), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/health/ready', status: 200, durationMs: 1 }) +
        '{"timestamp":"incompleta' // línea a medio escribir: se ignora
    );
    // Archivo rotado y comprimido de ayer.
    writeFileSync(join(gw, `application-${ayer}.log.gz`), gzipSync(
        linea({ timestamp: new Date(Date.now() - 20 * 3_600_000).toISOString(), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/api/productos', status: 200, durationMs: 30 })
    ));
    writeFileSync(join(sales, `application-${hoy}.log`),
        linea({ timestamp: ts(4900), level: 'info', service: 'sales', type: 'business', event: 'payment_approved', message: 'Pago simulado aprobado y pedido registrado', requestId: rid, cardBrand: 'visa', password: 'NO-DEBE-SALIR' }) +
        linea({ timestamp: ts(2000), level: 'error', service: 'sales', type: 'error', event: 'transaction_failed', message: 'La operación terminó con un fallo técnico' }) +
        'texto que no es json\n'
    );
    return { raiz, gw, sales, rid };
}

test('lector: archivos activos, rotados .gz, líneas incompletas y lectura incremental', async () => {
    const { raiz, gw, sales } = crearLogs();
    try {
        const fuentes = fuentesDesdeEntorno(`api-gateway=${gw},sales=${sales}`, raiz);
        const lector = new FileLogStore({ raiz, fuentes });
        // El rango termina un minuto en el futuro: las líneas agregadas después siguen dentro aunque la prueba sea lenta.
        const rango = { desdeMs: Date.now() - 2 * 86_400_000, hastaMs: Date.now() + 60_000 };
        let { registros } = await lector.leer(rango);
        assert.equal(registros.length, 7);
        assert.ok(registros.every((r) => !('password' in r)), 'solo campos permitidos');

        // El archivo activo crece: solo se agrega lo nuevo (y la línea antes incompleta, completada).
        appendFileSync(join(gw, `application-${hoy}.log`), '\n' + linea({ timestamp: ts(100), level: 'warn', service: 'api-gateway', type: 'error', event: 'request_error' }));
        ({ registros } = await lector.leer(rango));
        assert.equal(registros.length, 8);

        // Consultas concurrentes no duplican registros.
        appendFileSync(join(gw, `application-${hoy}.log`), linea({ timestamp: ts(50), level: 'info', service: 'api-gateway', type: 'application', event: 'x' }));
        const [a, b] = await Promise.all([lector.leer(rango), lector.leer(rango)]);
        assert.equal(a.registros.length, 9);
        assert.equal(b.registros.length, 9);
    } finally {
        rmSync(raiz, { recursive: true, force: true });
    }
});

test('lector: fuentes fuera de LOG_ROOT y directorios ausentes', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'tienda-obs-'));
    const afuera = mkdtempSync(join(tmpdir(), 'tienda-fuera-'));
    try {
        assert.throws(() => fuentesDesdeEntorno(`sales=${join(raiz, '..', 'otro')}`, raiz), /fuera de LOG_ROOT/);
        assert.throws(() => fuentesDesdeEntorno('../etc=/x', raiz), /inválida/);
        let enlaceCreado = true;
        try { symlinkSync(afuera, join(raiz, 'enlace'), 'junction'); } catch { enlaceCreado = false; }
        const fuentes = [{ servicio: 'ausente', dir: join(raiz, 'no-existe') }];
        if (enlaceCreado) fuentes.push({ servicio: 'enlace', dir: join(raiz, 'enlace') });
        writeFileSync(join(afuera, `application-${hoy}.log`), linea({ timestamp: ts(10), level: 'info', service: 'x', type: 'application', event: 'secreto' }));
        const lector = new FileLogStore({ raiz, fuentes });
        const { registros, fuentes: estado } = await lector.leer({ desdeMs: 0, hastaMs: Date.now() });
        assert.equal(registros.length, 0, 'no lee fuera de la raíz aunque sea mediante un enlace');
        assert.ok(estado.every((f) => f.disponible === false));
    } finally {
        rmSync(raiz, { recursive: true, force: true });
        rmSync(afuera, { recursive: true, force: true });
    }
});

test('API /api/logs: solo administradores, filtros, paginación, resumen y correlación por Request ID', { timeout: 10000 }, async (t) => {
    const { raiz, gw, sales, rid } = crearLogs();
    const fuentes = fuentesDesdeEntorno(`api-gateway=${gw},sales=${sales}`, raiz);
    const { server } = createObservabilityServer({ logStore: new FileLogStore({ raiz, fuentes }) });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    t.after(() => { server.close(); rmSync(raiz, { recursive: true, force: true }); });
    const get = (ruta, rol = 'admin') => fetch(url + ruta, { headers: authHeader(rol) });

    await assertHttpError(await get('/api/logs', null), 401);
    await assertHttpError(await get('/api/logs', 'cliente'), 403);
    await assertHttpError(await get('/api/logs/resumen', 'cliente'), 403);
    await assertHttpError(await get('/api/logs?nivel=fatal'), 400);
    await assertHttpError(await get('/api/logs?servicio=../../etc'), 400);
    await assertHttpError(await get('/api/logs?limite=5000'), 400);
    await assertHttpError(await get('/api/logs?desde=2020-01-01T00:00:00Z'), 400);

    const todos = await (await get('/api/logs?limite=3')).json();
    assert.equal(todos.total, 7);
    assert.equal(todos.registros.length, 3);
    assert.equal(todos.paginas, 3);
    assert.ok(Date.parse(todos.registros[0].timestamp) >= Date.parse(todos.registros[1].timestamp), 'más recientes primero');

    const correlados = await (await get(`/api/logs?requestId=${rid}`)).json();
    assert.deepEqual(correlados.registros.map((r) => r.service).sort(), ['api-gateway', 'sales']);

    const errores = await (await get('/api/logs?nivel=error&servicio=sales')).json();
    assert.equal(errores.total, 1);

    const resumen = await (await get('/api/logs/resumen')).json();
    // Solicitudes: solo Gateway, sin /health/ready.
    assert.equal(resumen.totales.solicitudes, 4);
    assert.equal(resumen.totales.respuestasFallidas, 1);
    assert.equal(resumen.totales.errores, 1);
    assert.equal(resumen.estadosHttp['4xx'], 1);
    assert.equal(resumen.latencia.maximaMs, 40);
    assert.ok(resumen.serie.length > 0);
    assert.ok(resumen.negocio.some((e) => e.nombre === 'payment_approved'));
    assert.ok(resumen.fuentes.every((f) => f.disponible));
});

test('Request ID: valida el formato, conserva el recibido y genera uno si falta', async () => {
    assert.ok(requestIdValido('11111111-2222-4333-8444-555555555555'));
    assert.ok(!requestIdValido('corto'));
    assert.ok(!requestIdValido('a'.repeat(200)));
    assert.ok(!requestIdValido('inyeccion\nlinea-falsa'));

    const correr = (entrante, opciones) => {
        const req = { headers: entrante ? { 'x-request-id': entrante } : {} };
        const encabezados = {};
        const res = { setHeader: (k, v) => { encabezados[k] = v; } };
        requestIdMiddleware(opciones)(req, res, () => {});
        return { req, encabezados };
    };
    const conservado = correr('abcdef12-req');
    assert.equal(conservado.req.id, 'abcdef12-req');
    assert.equal(conservado.encabezados['X-Request-ID'], 'abcdef12-req');
    const invalido = correr('mal id con espacios');
    assert.match(invalido.req.id, /^[0-9a-f-]{36}$/);
    const gateway = correr('abcdef12-req', { confiarEntrante: false });
    assert.notEqual(gateway.req.id, 'abcdef12-req', 'el Gateway siempre genera uno nuevo');
});
