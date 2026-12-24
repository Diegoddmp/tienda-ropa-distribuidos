// Prueba de integración con un MongoDB REAL: FileLogStore y MongoLogStore deben responder
// exactamente lo mismo para los mismos archivos de log (listado, filtros y resumen).
// Se omite si no se define MONGO_TEST_URL, por ejemplo:
//   MONGO_TEST_URL=mongodb://root:clave@127.0.0.1:27017/?authSource=admin npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { randomUUID } = require('node:crypto');
const { MongoConnection } = require('../src/infrastructure/mongo/MongoConnection');
const { LogIngestor } = require('../src/infrastructure/ingest/LogIngestor');
const { LogDirectory } = require('../src/infrastructure/files/logSources');
const { asegurarIndices } = require('../src/repositories/mongo/collections');
const { IngestRepository } = require('../src/repositories/IngestRepository');
const { FileLogStore } = require('../src/repositories/FileLogStore');
const { MongoLogStore } = require('../src/repositories/MongoLogStore');
const { LogQueryService } = require('../src/services/LogQueryService');
const { crearLoggerFalso } = require('./support/fakeMongo');

const URL_MONGO = process.env.MONGO_TEST_URL;
const linea = (o) => JSON.stringify(o) + '\n';
const ts = (msAtras) => new Date(Date.now() - msAtras).toISOString();
const dia = (msAtras) => new Date(Date.now() - msAtras).toISOString().slice(0, 10);

function escribirLogs(raiz) {
    const gw = join(raiz, 'gateway', 'api-gateway');
    const sales = join(raiz, 'sales', 'sales');
    mkdirSync(gw, { recursive: true });
    mkdirSync(sales, { recursive: true });
    const rid = '11111111-2222-4333-8444-555555555555';
    const rutas = ['/api/productos', '/api/pedidos/:id', '/api/pagos/checkout', '/health/ready', '/socket.io/', '/api/categorias'];
    const metodos = ['GET', 'POST', 'PATCH'];
    const estados = [200, 201, 304, 400, 404, 500, 502];
    let gwHoy = '';
    let salesHoy = '';
    for (let i = 0; i < 300; i++) {
        const atras = (i * 7919) % (20 * 3_600_000);
        gwHoy += linea({
            timestamp: ts(atras), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed',
            method: metodos[i % 3], path: rutas[i % rutas.length], status: estados[i % estados.length],
            ...(i % 11 ? { durationMs: (i * 37) % 500 + 0.25 } : {}), ...(i % 50 === 0 ? { requestId: rid } : {})
        });
        salesHoy += linea({
            timestamp: ts(atras + 13), level: ['info', 'warn', 'error', 'http', 'debug'][i % 5], service: 'sales',
            type: ['business', 'security', 'error', 'application'][i % 4],
            event: ['payment_approved', 'payment_rejected', 'login_failed', 'transaction_failed', 'stock_insufficient'][i % 5],
            message: i % 3 ? 'Pago simulado ÁPROBADO' : 'Operación terminó', ...(i % 50 === 0 ? { requestId: rid } : {})
        });
    }
    // Archivos de "hoy" y uno rotado de hace 30 h; el día de cada archivo coincide con sus registros.
    const hoy = dia(0);
    const enDia = (txt, d) => txt.split('\n').filter((l) => l && JSON.parse(l).timestamp.startsWith(d)).join('\n') + '\n';
    writeFileSync(join(gw, `application-${hoy}.log`), enDia(gwHoy, hoy) + '{"incompleta');
    writeFileSync(join(sales, `application-${hoy}.log`), enDia(salesHoy, hoy));
    const ayer = dia(86_400_000);
    if (enDia(gwHoy, ayer).length > 1) writeFileSync(join(gw, `application-${ayer}.log.gz`), gzipSync(enDia(gwHoy, ayer)));
    if (enDia(salesHoy, ayer).length > 1) writeFileSync(join(sales, `application-${ayer}.log`), enDia(salesHoy, ayer));
    writeFileSync(join(gw, `application-${dia(30 * 3_600_000)}.1.log.gz`), gzipSync(linea({
        timestamp: ts(30 * 3_600_000), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/api/productos', status: 200, durationMs: 12
    })));
    return { fuentes: [{ servicio: 'api-gateway', dir: gw }, { servicio: 'sales', dir: sales }], rid };
}

test('FileLogStore y MongoLogStore devuelven el mismo JSON', { skip: !URL_MONGO && 'MONGO_TEST_URL no definida', timeout: 60_000 }, async (t) => {
    const raiz = mkdtempSync(join(tmpdir(), 'tienda-equiv-'));
    const conexion = new MongoConnection({ url: URL_MONGO, dbName: `observability_test_${randomUUID().slice(0, 8)}`, alConectar: asegurarIndices });
    t.after(async () => {
        rmSync(raiz, { recursive: true, force: true });
        await (await conexion.db()).dropDatabase().catch(() => {});
        await conexion.cerrar();
    });
    const { fuentes, rid } = escribirLogs(raiz);

    const ingestor = new LogIngestor({
        fuentes, directorio: new LogDirectory({ raiz }), repositorio: new IngestRepository({ connection: conexion }), logger: crearLoggerFalso()
    });
    const { insertados } = await ingestor.ejecutarCiclo();
    assert.ok(insertados > 500);
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 0, 'segundo ciclo sin duplicados');

    // Índices creados en el servidor real (incluido el TTL).
    const indices = await (await conexion.db()).collection('logs').indexes();
    assert.equal(indices.find((i) => i.name === 'timestamp_ttl').expireAfterSeconds, 14 * 86_400);

    const archivos = new LogQueryService({ logStore: new FileLogStore({ raiz, fuentes }) });
    const mongo = new LogQueryService({ logStore: new MongoLogStore({ connection: conexion, fuentes, estadoFuentes: ingestor }) });
    const ahora = Date.now() + 1000;
    const casos = [
        {},
        { servicio: 'sales' },
        { nivel: 'error' },
        { tipo: 'business', evento: 'payment_approved' },
        { requestId: rid },
        { q: 'áprobado' },
        { q: 'api/pedidos' },
        { pagina: 3, limite: 7 },
        { desdeMs: ahora - 2 * 3_600_000 },
        { desdeMs: ahora - 9 * 3_600_000 },
        { desdeMs: ahora - 7 * 86_400_000 }
    ];
    for (const caso of casos) {
        const f = { desdeMs: ahora - 86_400_000, hastaMs: ahora, pagina: 1, limite: 200, ...caso };
        const [listaA, listaM] = await Promise.all([archivos.listar(f), mongo.listar(f)]);
        // A igual timestamp y servicio el orden no está definido: se compara como conjunto ordenado.
        const clave = (r) => JSON.stringify(r);
        assert.equal(listaM.total, listaA.total, `total ${JSON.stringify(caso)}`);
        if (listaA.total <= f.limite) {
            assert.deepEqual(listaM.registros.map(clave).sort(), listaA.registros.map(clave).sort(), `registros ${JSON.stringify(caso)}`);
        }
        assert.deepEqual(listaM.registros.map((r) => r.timestamp), listaA.registros.map((r) => r.timestamp), `orden ${JSON.stringify(caso)}`);
        assert.deepEqual(listaM.fuentes, listaA.fuentes, `fuentes ${JSON.stringify(caso)}`);
        assert.deepEqual(await mongo.resumir(f), await archivos.resumir(f), `resumen ${JSON.stringify(caso)}`);
    }
});
