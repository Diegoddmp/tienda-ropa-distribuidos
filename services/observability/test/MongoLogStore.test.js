// Pruebas de MongoLogStore y de la construcción de consultas (sin servidor MongoDB).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AppError } = require('@tienda/shared');
const q = require('../src/repositories/mongo/mongoQueries');
const { MongoLogStore } = require('../src/repositories/MongoLogStore');
const { LogQueryService } = require('../src/services/LogQueryService');
const { aDocumento, aRegistroPublico, idDeRegistro } = require('../src/repositories/mongo/logMapper');
const { parsearLinea, publico } = require('../src/domain/logRecord');
const { agregarRegistros, construirResumen, planIntervalos } = require('../src/domain/logSummary');
const { INDICES, asegurarIndices } = require('../src/repositories/mongo/collections');
const { FakeConnection, errorDeMongo } = require('./support/fakeMongo');

const HORA = 3_600_000;
const ahora = Date.parse('2026-12-20T12:00:00.000Z');
const filtrosBase = { desdeMs: ahora - 24 * HORA, hastaMs: ahora, pagina: 2, limite: 10 };

test('construirFiltro: rango como Date, filtros exactos y búsqueda literal en _q', () => {
    const filtro = q.construirFiltro({
        ...filtrosBase, servicio: 'sales', nivel: 'error', tipo: 'business', evento: 'payment_approved',
        requestId: 'abcdef12-req', q: 'a.b(c)'
    });
    assert.deepEqual(filtro, {
        timestamp: { $gte: new Date(filtrosBase.desdeMs), $lte: new Date(filtrosBase.hastaMs) },
        service: 'sales', level: 'error', type: 'business', event: 'payment_approved',
        requestId: 'abcdef12-req', _q: { $regex: 'a\\.b\\(c\\)' }
    });
    // El resumen ignora nivel, tipo y evento (igual que FileLogStore).
    const resumen = q.construirFiltro({ ...filtrosBase, nivel: 'error', tipo: 'http', evento: 'x' }, { conDetalle: false });
    assert.deepEqual(Object.keys(resumen), ['timestamp']);
});

test('opcionesPagina: más recientes primero, desempate por servicio y sin campos internos', () => {
    assert.deepEqual(q.opcionesPagina(filtrosBase, 5000), {
        sort: { timestamp: -1, service: 1 }, skip: 10, limit: 10, projection: { _id: 0, _q: 0 }, maxTimeMS: 5000
    });
});

test('pipelineResumen: $match con índices y $facet con todos los conteos', () => {
    const plan = planIntervalos(filtrosBase.desdeMs, filtrosBase.hastaMs);
    const pipeline = q.pipelineResumen({ ...filtrosBase, nivel: 'warn', servicio: 'sales' }, plan);
    assert.equal(pipeline.length, 2);
    assert.deepEqual(pipeline[0].$match, {
        timestamp: { $gte: new Date(filtrosBase.desdeMs), $lte: new Date(filtrosBase.hastaMs) }, service: 'sales'
    });
    assert.deepEqual(Object.keys(pipeline[1].$facet).sort(),
        ['duraciones', 'estados', 'negocio', 'niveles', 'rutas', 'seguridad', 'serie', 'servicios', 'totales']);
    const cubo = JSON.stringify(pipeline[1].$facet.serie[0].$group._id);
    assert.ok(cubo.includes(String(plan.inicio)) && cubo.includes(String(plan.paso)) && cubo.includes(String(plan.cubos - 1)));
    // Las duraciones se ordenan antes de acumularse (percentiles exactos, no aproximados).
    assert.deepEqual(pipeline[1].$facet.duraciones[1], { $sort: { durationMs: 1 } });
});

test('leerAgregados + construirResumen: mismo resultado que la agregación en memoria', () => {
    const t = (min) => new Date(ahora - min * 60_000).toISOString();
    const lineas = [
        { timestamp: t(50), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/api/productos', status: 200, durationMs: 10 },
        { timestamp: t(40), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'POST', path: '/api/pagos/checkout', status: 502, durationMs: 30 },
        { timestamp: t(30), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', method: 'GET', path: '/health/ready', status: 200, durationMs: 1 },
        { timestamp: t(20), level: 'info', service: 'sales', type: 'business', event: 'payment_approved' },
        { timestamp: t(10), level: 'error', service: 'sales', type: 'error', event: 'transaction_failed' },
        { timestamp: t(5), level: 'warn', service: 'auth', type: 'security', event: 'login_failed' }
    ].map((o) => parsearLinea(JSON.stringify(o), 'x'));
    const f = { desdeMs: ahora - 2 * HORA, hastaMs: ahora };
    const plan = planIntervalos(f.desdeMs, f.hastaMs);
    const esperado = construirResumen(agregarRegistros(lineas, plan), f, plan, []);

    // Resultado del $facet tal como lo devolvería MongoDB para esos registros (orden de grupos arbitrario).
    const idx = (min) => Math.floor((ahora - min * 60_000 - plan.inicio) / plan.paso);
    const facet = {
        totales: [{ _id: null, registros: 6, solicitudes: 2, fallidas: 1 }],
        niveles: [{ _id: 'warn', total: 1 }, { _id: 'http', total: 3 }, { _id: 'error', total: 1 }, { _id: 'info', total: 1 }],
        servicios: [
            { _id: 'sales', registros: 2, errores: 1, advertencias: 0 },
            { _id: 'auth', registros: 1, errores: 0, advertencias: 1 },
            { _id: 'api-gateway', registros: 3, errores: 0, advertencias: 0 }
        ],
        serie: [50, 40, 30, 20, 10, 5].map((m, i) => ({
            _id: idx(m), solicitudes: i < 2 ? 1 : 0, fallidas: i === 1 ? 1 : 0, errores: i === 4 ? 1 : 0,
            advertencias: i === 5 ? 1 : 0, suma: [10, 30][i] || 0, n: i < 2 ? 1 : 0
        })),
        rutas: [
            { _id: 'POST /api/pagos/checkout', total: 1, fallidas: 1, suma: 30, n: 1 },
            { _id: 'GET /api/productos', total: 1, fallidas: 0, suma: 10, n: 1 }
        ],
        estados: [{ _id: 5, total: 1 }, { _id: 2, total: 1 }],
        duraciones: [{ _id: null, valores: [10, 30] }],
        negocio: [{ _id: 'payment_approved', total: 1 }],
        seguridad: [{ _id: 'login_failed', total: 1 }]
    };
    assert.deepEqual(construirResumen(q.leerAgregados(facet), f, plan, []), esperado);
    // Resultado vacío (sin registros): forma completa con ceros.
    const vacio = construirResumen(q.leerAgregados({ totales: [], niveles: [], servicios: [], serie: [], rutas: [], estados: [], duraciones: [], negocio: [], seguridad: [] }), f, plan, []);
    assert.equal(vacio.totales.registros, 0);
    assert.equal(vacio.latencia.p95Ms, null);
    assert.equal(vacio.serie.length, plan.cubos);
});

test('logMapper: documento con timestamp Date y _q; vuelta al mismo JSON público', () => {
    const linea = JSON.stringify({ timestamp: '2026-12-20T10:00:00.000Z', level: 'info', service: 'sales', type: 'business', event: 'Pago_OK', message: 'Pago APROBADO', password: 'x' });
    const registro = parsearLinea(linea, 'sales');
    const doc = aDocumento(registro, idDeRegistro('sales', 'application-2026-12-20.log', 0, linea));
    assert.ok(doc.timestamp instanceof Date);
    assert.equal(doc._q, 'pago aprobado pago_ok');
    assert.ok(!('password' in doc) && !('ms' in doc));
    assert.deepEqual(aRegistroPublico(doc), publico(registro));
    // _id determinista: misma línea en el mismo byte → mismo _id; otro byte → otro _id.
    assert.equal(idDeRegistro('s', 'a.log', 10, linea), idDeRegistro('s', 'a.log', 10, linea));
    assert.notEqual(idDeRegistro('s', 'a.log', 10, linea), idDeRegistro('s', 'a.log', 11, linea));
});

test('asegurarIndices: índices de consulta y TTL de 14 días en timestamp', async () => {
    const conexion = new FakeConnection();
    const db = await conexion.db();
    assert.deepEqual(await asegurarIndices(db), []);
    const logs = db.collection('logs').indices;
    assert.deepEqual(logs.map((i) => i.key), INDICES.logs.map((i) => i.key));
    assert.deepEqual(logs.map((i) => JSON.stringify(i.key)), [
        '{"timestamp":-1}', '{"service":1,"timestamp":-1}', '{"level":1,"timestamp":-1}', '{"event":1}', '{"requestId":1}'
    ]);
    assert.equal(logs.find((i) => i.expireAfterSeconds).expireAfterSeconds, 14 * 86_400);
});

function crearStore() {
    const conexion = new FakeConnection();
    const estado = new Map([['sales', true], ['api-gateway', false]]);
    const store = new MongoLogStore({
        connection: conexion,
        fuentes: [{ servicio: 'sales' }, { servicio: 'api-gateway' }, { servicio: 'auth' }],
        estadoFuentes: { disponible: (s) => estado.get(s) },
        maxTimeMS: 4000,
        ahora: () => ahora
    });
    return { conexion, store, logs: conexion.baseDatos.collection('logs'), offsets: conexion.baseDatos.collection('ingest_offsets') };
}

test('MongoLogStore.buscar + LogQueryService.listar: misma forma de respuesta que con archivos', async () => {
    const { store, logs, offsets } = crearStore();
    const linea = JSON.stringify({ timestamp: '2026-12-20T11:00:00.000Z', level: 'warn', service: 'sales', type: 'error', event: 'request_error' });
    const { _id, _q, ...doc } = aDocumento(parsearLinea(linea, 'sales'), 'id1');
    logs.respuestas.find = [doc];
    logs.respuestas.count = 11;
    logs.respuestas.aggregate = [{ _id: 'sales', ultimo: new Date('2026-12-20T11:00:00.000Z') }];
    offsets.respuestas.aggregate = [{ _id: 'sales', archivos: 2 }];

    const servicio = new LogQueryService({ logStore: store });
    const respuesta = await servicio.listar({ ...filtrosBase, nivel: 'warn' });
    assert.deepEqual(Object.keys(respuesta), ['total', 'pagina', 'limite', 'paginas', 'registros', 'fuentes', 'servicios']);
    assert.equal(respuesta.total, 11);
    assert.equal(respuesta.paginas, 2);
    assert.deepEqual(respuesta.registros, [{ timestamp: '2026-12-20T11:00:00.000Z', level: 'warn', service: 'sales', type: 'error', event: 'request_error' }]);
    assert.deepEqual(respuesta.servicios, ['sales', 'api-gateway', 'auth']);
    assert.deepEqual(respuesta.fuentes, [
        { servicio: 'api-gateway', disponible: false, archivos: 0, ultimoRegistro: null },
        { servicio: 'auth', disponible: false, archivos: 0, ultimoRegistro: null },
        { servicio: 'sales', disponible: true, archivos: 2, ultimoRegistro: '2026-12-20T11:00:00.000Z' }
    ]);

    const find = logs.llamadas.find((l) => l.op === 'find');
    assert.equal(find.args[0].level, 'warn');
    assert.equal(find.args[1].skip, 10);
    assert.equal(find.args[1].maxTimeMS, 4000);
});

test('MongoLogStore.agregar: ejecuta el pipeline y devuelve agregados + fuentes', async () => {
    const { store, logs } = crearStore();
    logs.respuestas.aggregate = (pipeline) => (pipeline[1]?.$facet
        ? [{ totales: [{ registros: 3, solicitudes: 1, fallidas: 0 }], niveles: [{ _id: 'info', total: 3 }] }]
        : []);
    const servicio = new LogQueryService({ logStore: store });
    const resumen = await servicio.resumir({ ...filtrosBase, servicio: 'sales' });
    assert.equal(resumen.totales.registros, 3);
    assert.equal(resumen.porNivel.info, 3);
    assert.deepEqual(resumen.fuentes.map((f) => f.servicio), ['sales'], 'el filtro de servicio limita las fuentes');
    assert.deepEqual(Object.keys(resumen), ['rango', 'totales', 'latencia', 'estadosHttp', 'porNivel', 'porServicio', 'serie', 'rutas', 'negocio', 'seguridad', 'fuentes']);
});

test('MongoLogStore: MongoDB caído → 503; consulta lenta → 504; otros errores no se ocultan', async () => {
    const { conexion, store, logs } = crearStore();
    conexion.caida = true;
    await assert.rejects(store.buscar(filtrosBase), (e) => e instanceof AppError && e.status === 503 && /base de logs/.test(e.message));
    conexion.caida = false;
    logs.falla = errorDeMongo('MongoServerError', 50);
    await assert.rejects(store.agregar(filtrosBase, planIntervalos(filtrosBase.desdeMs, filtrosBase.hastaMs)), (e) => e.status === 504);
    logs.falla = new TypeError('fallo de programación');
    await assert.rejects(store.buscar(filtrosBase), TypeError);
});

test('rangoDeArchivos: mismos días que LogDirectory.archivosDe()', () => {
    const DIA = 86_400_000;
    const r = q.rangoDeArchivos({ desdeMs: Date.parse('2026-12-19T06:00:00Z'), hastaMs: Date.parse('2026-12-20T12:00:00Z') }, ahora);
    // El archivo del 18 termina el 19 a las 00:00 (< desde): no se cruza. Sí los del 19 y 20.
    assert.deepEqual(r.dia, { $gte: new Date('2026-12-19T00:00:00Z'), $lte: new Date('2026-12-20T00:00:00Z') });
    assert.deepEqual(r.timestamp, { $gte: new Date('2026-12-19T00:00:00Z'), $lt: new Date(Date.parse('2026-12-20T00:00:00Z') + DIA) });
});
