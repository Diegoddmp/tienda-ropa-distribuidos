// Pruebas del ingestor archivos → MongoDB con una base falsa en memoria.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync, readFileSync, unlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { gzipSync } = require('node:zlib');
const { LogIngestor } = require('../src/infrastructure/ingest/LogIngestor');
const { LogDirectory } = require('../src/infrastructure/files/logSources');
const { IngestRepository } = require('../src/repositories/IngestRepository');
const { FakeConnection, crearLoggerFalso } = require('./support/fakeMongo');

const hoy = new Date().toISOString().slice(0, 10);
const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const linea = (o) => JSON.stringify(o) + '\n';
const ts = (msAtras) => new Date(Date.now() - msAtras).toISOString();

function preparar(t) {
    const raiz = mkdtempSync(join(tmpdir(), 'tienda-ingest-'));
    const sales = join(raiz, 'sales', 'sales');
    const gw = join(raiz, 'gateway', 'api-gateway');
    mkdirSync(sales, { recursive: true });
    mkdirSync(gw, { recursive: true });
    t.after(() => rmSync(raiz, { recursive: true, force: true }));
    const conexion = new FakeConnection();
    const fuentes = [{ servicio: 'sales', dir: sales }, { servicio: 'api-gateway', dir: gw }, { servicio: 'auth', dir: join(raiz, 'no-existe') }];
    const crear = (logger = crearLoggerFalso()) => new LogIngestor({
        fuentes,
        directorio: new LogDirectory({ raiz }),
        repositorio: new IngestRepository({ connection: conexion }),
        logger,
        tamanoLote: 2
    });
    const db = conexion.baseDatos;
    return { raiz, sales, gw, conexion, crear, logs: db.collection('logs'), offsets: db.collection('ingest_offsets') };
}

test('ingesta: archivos activos y .gz, líneas incompletas, incremental y sin duplicados', async (t) => {
    const { sales, gw, crear, logs, offsets } = preparar(t);
    const activo = join(sales, `application-${hoy}.log`);
    writeFileSync(activo,
        linea({ timestamp: ts(5000), level: 'info', service: 'sales', type: 'business', event: 'payment_approved', message: 'Pago Aprobado', password: 'NO-DEBE-SALIR' }) +
        'texto que no es json\n' +
        linea({ timestamp: ts(4000), level: 'error', service: 'sales', type: 'error', event: 'transaction_failed' }) +
        '{"timestamp":"incompleta'
    );
    writeFileSync(join(gw, `application-${ayer}.log.gz`), gzipSync(
        linea({ timestamp: ts(20 * 3_600_000), level: 'http', service: 'api-gateway', type: 'http', event: 'request_completed', path: '/api/productos', status: 200, durationMs: 30 })
    ));

    const ingestor = crear();
    assert.deepEqual(await ingestor.ejecutarCiclo(), { omitido: false, insertados: 3 });
    assert.equal(logs.docs.size, 3);
    const doc = [...logs.docs.values()].find((d) => d.event === 'payment_approved');
    assert.ok(doc.timestamp instanceof Date, 'timestamp se guarda como Date');
    assert.equal(doc._q, 'pago aprobado payment_approved');
    assert.ok(!('password' in doc), 'solo campos permitidos');
    assert.equal(ingestor.disponible('sales'), true);
    assert.equal(ingestor.disponible('auth'), false, 'directorio ausente');

    // Offsets: el activo queda en el byte de la última línea completa; el .gz marcado como leído.
    const offsetActivo = offsets.docs.get(`sales/application-${hoy}.log`);
    assert.equal(offsetActivo.offset, readFileSync(activo).lastIndexOf(0x0a) + 1);
    assert.equal(offsetActivo.dia.toISOString(), `${hoy}T00:00:00.000Z`);
    assert.equal(offsets.docs.get(`api-gateway/application-${ayer}.log`).gz, true);

    // Sin cambios: no se inserta nada ni se consulta MongoDB por cada archivo (caché de offsets).
    const antes = logs.llamadas.length;
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 0);
    assert.equal(logs.llamadas.length, antes);

    // El activo crece y la línea incompleta se completa: solo entra lo nuevo.
    appendFileSync(activo, '\n' + linea({ timestamp: ts(100), level: 'warn', service: 'sales', type: 'error', event: 'request_error' }));
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 1);
    assert.equal(logs.docs.size, 4);
});

test('reinicio: continúa desde ingest_offsets; sin offsets, el _id determinista evita duplicados', async (t) => {
    const { sales, crear, logs, offsets } = preparar(t);
    const activo = join(sales, `application-${hoy}.log`);
    writeFileSync(activo, linea({ timestamp: ts(3000), level: 'info', service: 'sales', type: 'application', event: 'a' }) +
        linea({ timestamp: ts(2000), level: 'info', service: 'sales', type: 'application', event: 'b' }) +
        linea({ timestamp: ts(1000), level: 'info', service: 'sales', type: 'application', event: 'c' }));
    assert.equal((await crear().ejecutarCiclo()).insertados, 3);

    // Nuevo proceso (caché vacía): lee el offset guardado y no reinserta.
    const inserciones = () => logs.llamadas.filter((l) => l.op === 'insertMany').length;
    const previas = inserciones();
    assert.equal((await crear().ejecutarCiclo()).insertados, 0);
    assert.equal(inserciones(), previas, 'no relee lo ya ingerido');

    // Se pierden los offsets (o un fallo ocurrió antes de guardarlos): se relee todo,
    // las inserciones ordered:false rechazan los _id repetidos y no hay duplicados.
    offsets.docs.clear();
    appendFileSync(activo, linea({ timestamp: ts(500), level: 'info', service: 'sales', type: 'application', event: 'd' }));
    assert.equal((await crear().ejecutarCiclo()).insertados, 1);
    assert.equal(logs.docs.size, 4);
    assert.ok(logs.llamadas.filter((l) => l.op === 'insertMany').every((l) => l.args[1].ordered === false));
});

test('rotación: el .gz continúa desde el offset del archivo activo que reemplaza', async (t) => {
    const { sales, crear, logs } = preparar(t);
    const activo = join(sales, `application-${ayer}.log`);
    const primera = linea({ timestamp: ts(25 * 3_600_000), level: 'info', service: 'sales', type: 'application', event: 'antes' });
    writeFileSync(activo, primera);
    const ingestor = crear();
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 1);

    // Winston escribe una línea más, rota y comprime: el activo desaparece y queda el .gz.
    const segunda = linea({ timestamp: ts(24 * 3_600_000), level: 'info', service: 'sales', type: 'application', event: 'despues' });
    writeFileSync(join(sales, `application-${ayer}.log.gz`), gzipSync(primera + segunda));
    unlinkSync(activo);
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 1);
    assert.deepEqual([...logs.docs.values()].map((d) => d.event).sort(), ['antes', 'despues']);
    assert.equal((await ingestor.ejecutarCiclo()).insertados, 0, 'el .gz ya leído no se vuelve a procesar');
});

test('MongoDB caído: el ciclo se omite y dependency_unavailable se registra una sola vez', async (t) => {
    const { sales, conexion, crear, logs } = preparar(t);
    writeFileSync(join(sales, `application-${hoy}.log`), linea({ timestamp: ts(1000), level: 'info', service: 'sales', type: 'application', event: 'a' }));
    const logger = crearLoggerFalso();
    const ingestor = crear(logger);
    conexion.caida = true;
    assert.deepEqual(await ingestor.ejecutarCiclo(), { omitido: true, insertados: 0 });
    assert.deepEqual(await ingestor.ejecutarCiclo(), { omitido: true, insertados: 0 });
    const eventos = () => logger.registros.filter((r) => r.dependency === 'mongodb').map((r) => r.event);
    assert.deepEqual(eventos(), ['dependency_unavailable']);

    // Falla a mitad de ciclo (por ejemplo, al insertar): también se omite sin lanzar.
    conexion.caida = false;
    logs.falla = Object.assign(new Error('socket cerrado'), { name: 'MongoNetworkError' });
    assert.equal((await ingestor.ejecutarCiclo()).omitido, true);
    assert.deepEqual(eventos(), ['dependency_unavailable', 'dependency_ready', 'dependency_unavailable']);

    // Vuelve: se ingiere lo pendiente.
    logs.falla = null;
    assert.deepEqual(await ingestor.ejecutarCiclo(), { omitido: false, insertados: 1 });
    assert.deepEqual(eventos(), ['dependency_unavailable', 'dependency_ready', 'dependency_unavailable', 'dependency_ready']);
});

test('iniciar/detener: ciclos periódicos sin solaparse', async (t) => {
    const { sales, crear, logs } = preparar(t);
    writeFileSync(join(sales, `application-${hoy}.log`), linea({ timestamp: ts(1000), level: 'info', service: 'sales', type: 'application', event: 'a' }));
    const ingestor = crear();
    ingestor.intervaloMs = 10;
    const [a, b] = [ingestor.ejecutarCiclo(), ingestor.ejecutarCiclo()];
    assert.equal(a, b, 'una llamada durante un ciclo en curso reutiliza el mismo ciclo');
    await a;
    ingestor.iniciar();
    await new Promise((r) => setTimeout(r, 50));
    await ingestor.detener();
    assert.equal(logs.docs.size, 1);
});
