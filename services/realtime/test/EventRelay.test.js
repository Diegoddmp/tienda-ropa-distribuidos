const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MemoryEventBus, RedisEventBus, crearMensaje } = require('@tienda/shared');
const { EventRelay } = require('../src/services/EventRelay');

const logger = { debug() {}, warn() {}, error() {} };

// io falso: registra a qué salas y con qué evento se emitió (solo conexiones locales).
function ioFalso() {
    const emitidos = [];
    const operador = (salas) => ({
        to: (sala) => operador([...salas, sala]),
        emit: (evento, datos) => emitidos.push({ salas, evento, datos })
    });
    return { emitidos, io: { local: operador([]) } };
}

test('entrega a todos cuando el mensaje no tiene salas, y solo a sus salas cuando las tiene', async () => {
    const bus = new MemoryEventBus();
    const { io, emitidos } = ioFalso();
    const relay = new EventRelay({ io, bus, logger });
    await relay.iniciar();

    await bus.publicar(crearMensaje({ evento: 'inventory:update', origen: 'sales' }));
    await bus.publicar(crearMensaje({ evento: 'order:new', salas: ['admins', 'usuario:7'], datos: { id: 1 }, origen: 'sales' }));

    assert.deepEqual(emitidos, [
        { salas: [], evento: 'inventory:update', datos: null },
        { salas: ['admins', 'usuario:7'], evento: 'order:new', datos: { id: 1 } }
    ]);

    await relay.detener();
    await bus.publicar(crearMensaje({ evento: 'inventory:update', origen: 'sales' }));
    assert.equal(emitidos.length, 2, 'después de detener ya no entrega');
});

test('con dos réplicas, cada una entrega solo a sus conexiones (sin duplicados por réplica)', async () => {
    const bus = new MemoryEventBus();
    const a = ioFalso();
    const b = ioFalso();
    await new EventRelay({ io: a.io, bus, logger }).iniciar();
    await new EventRelay({ io: b.io, bus, logger }).iniciar();
    await bus.publicar(crearMensaje({ evento: 'inventory:update', origen: 'sales' }));
    assert.equal(a.emitidos.length, 1);
    assert.equal(b.emitidos.length, 1);
});

test('RedisEventBus: publica JSON en el canal y descarta mensajes inválidos', async () => {
    const publicados = [];
    let alRecibir;
    const avisos = [];
    const bus = new RedisEventBus({
        logger: { warn: (_m, meta) => avisos.push(meta.event) },
        publicador: { isReady: true, publish: async (canal, texto) => publicados.push({ canal, texto }) },
        suscriptor: { subscribe: async (_canal, fn) => { alRecibir = fn; }, unsubscribe: async () => {} }
    });
    await bus.publicar(crearMensaje({ evento: 'order:status', salas: ['admins'], datos: { id: 2 }, origen: 'sales' }));
    assert.equal(publicados[0].canal, 'tienda:tiempo-real');
    assert.equal(JSON.parse(publicados[0].texto).evento, 'order:status');

    const recibidos = [];
    await bus.suscribir((m) => recibidos.push(m));
    alRecibir(publicados[0].texto);
    alRecibir('no es json');
    alRecibir(JSON.stringify({ evento: 'x', salas: 'admins' }));
    assert.equal(recibidos.length, 1);
    assert.deepEqual(avisos, ['realtime_event_invalid', 'realtime_event_invalid']);
});

test('RedisEventBus: si Redis no está listo, publicar no lanza y deja un aviso', async () => {
    const avisos = [];
    const bus = new RedisEventBus({ logger: { warn: (_m, meta) => avisos.push(meta.event) }, publicador: { isReady: false } });
    await bus.publicar(crearMensaje({ evento: 'inventory:update', origen: 'sales' }));
    assert.deepEqual(avisos, ['realtime_event_not_published']);
});
