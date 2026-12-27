// Pruebas de los avisos a la administración y del avance automático de pedidos (sin PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { authHeader } = require('./test-tokens.cjs');
const { createMemoryServer } = require('../tests/support/memory-server.cjs');
const { avisoDeStock } = require('../services/sales/src/domain/avisos');
const { OrderAutomationService } = require('../services/sales/src/services/OrderAutomationService');

test('stock: avisa solo al cruzar el límite', () => {
    const v = { nombre: 'Polo', talla: 'M', color: 'Negro' };
    assert.equal(avisoDeStock(v, 8, 5), null);
    assert.equal(avisoDeStock(v, 5, 4).tipo, 'stock_bajo');
    assert.equal(avisoDeStock(v, 4, 3), null);
    assert.match(avisoDeStock(v, 6, 1).mensaje, /queda 1$/);
    assert.equal(avisoDeStock(v, 8, 0).tipo, 'agotado');
    assert.equal(avisoDeStock(v, 1, 0).tipo, 'agotado');
});

test('una compra guarda y publica los avisos; cada quien lee los suyos', async (t) => {
    const server = await createMemoryServer();
    t.after(() => server.close());
    const publicados = [];
    await server.eventBus.suscribir((m) => { if (m.evento === 'notice:new') publicados.push(m); });
    const pagar = (numero, cantidad, clave = randomUUID()) => fetch(server.url + '/api/pagos/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': clave, ...authHeader('cliente') },
        body: JSON.stringify({ nombre_cliente: 'Ana', items: [{ variante_id: 1, cantidad }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000' }, tarjeta: { numero, titular: 'Ana', vencimiento: '12/30', cvv: '123' } })
    });
    const avisos = (rol, ruta = '', opciones = {}) => fetch(server.url + '/api/avisos' + ruta, { ...opciones, headers: { 'Content-Type': 'application/json', ...authHeader(rol) } });

    assert.equal((await pagar('4000000000000002', 1)).status, 402);
    assert.equal(server.state.notices.length, 0, 'un pago rechazado no avisa');

    const clave = randomUUID();
    assert.equal((await pagar('4242424242424242', 4, clave)).status, 201);
    assert.equal((await pagar('4242424242424242', 4, clave)).status, 200);
    assert.deepEqual(server.state.notices.map((a) => a.tipo), ['pedido_nuevo', 'stock_bajo'], 'el reintento no repite avisos');
    assert.equal(publicados.length, 1);
    assert.deepEqual(publicados[0].salas, ['admins']);

    assert.equal((await avisos(null)).status, 401);
    assert.deepEqual(await (await avisos('cliente')).json(), { avisos: [], sin_leer: 0 }, 'el cliente no ve los avisos de la tienda');
    const lista = await (await avisos('admin')).json();
    assert.equal(lista.sin_leer, 2);
    // Sin clic en exprés: envío normal, sale en la siguiente jornada.
    assert.match(lista.avisos[1].mensaje, /^Por preparar, sale .+ desde las 08:00: pedido #1 de Ana, 4 prendas por \$60\.00/);
    const leer = (hasta) => avisos('admin', '/leidos', { method: 'PATCH', body: JSON.stringify({ hasta }) });
    assert.equal((await leer('x')).status, 400);
    assert.deepEqual(await (await leer('1')).json(), { sin_leer: 1 });

    const estado = (rol, valor) => fetch(server.url + '/api/pedidos/1/estado', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeader(rol) }, body: JSON.stringify({ estado: valor })
    });
    assert.equal((await estado('admin', 'preparando')).status, 200);
    assert.equal((await estado('cliente', 'enviado')).status, 403);
    assert.equal((await estado('admin', 'enviado')).status, 409, 'solo sale con un repartidor');
    assert.deepEqual(server.state.notices.slice(2).map((a) => [a.tipo, a.usuario_id === null]),
        [['pedido_estado', false]]);
    const delCliente = await (await avisos('cliente')).json();
    assert.equal(delCliente.sin_leer, 1);
    assert.match(delCliente.avisos[0].mensaje, /^Pedido preparado: /);
    assert.equal((await (await avisos('otroCliente')).json()).avisos.length, 0);
    assert.deepEqual(publicados.slice(1).map((m) => m.salas[0] === 'admins'), [false]);
});

test('avance automático: sin pisar una cancelación y sin enviar sin aprobación', async () => {
    const pedidos = { 1: 'pendiente', 2: 'cancelado', 3: 'preparando' };
    const historial = [];
    const emitidos = [];
    const avisados = [];
    let tareas = 0;
    const servicio = new OrderAutomationService({
        orderRepository: {
            // El 2 se canceló después de haber sido elegido.
            listosParaAvanzar: async ({ estado }) => (estado === 'pendiente' ? [1, 2] : [3]),
            bloquear: async (id) => ({ id, estado: pedidos[id] }),
            cambiarEstado: async (id, estado) => { pedidos[id] = estado; return { id, estado, usuario_id: 5 }; },
            registrarHistorial: async (h) => { historial.push(h); },
            estadoDePago: async () => ({ estado_pago: 'aprobado' })
        },
        noticeRepository: { crearVarios: async (a) => a },
        tareas: [async () => { tareas += 1; }],
        transactions: { run: (_n, fn) => fn({}) },
        notifier: { avisosCreados: (a) => avisados.push(...a.map((x) => x.tipo)), estadoPedidoActualizado: (p) => emitidos.push([p.id, p.estado, p.estado_pago]) },
        logger: { info() {}, warn() {} },
        pasos: [{ desde: 'pendiente', hacia: 'preparando', segundos: 1 }]
    });
    await servicio.procesar();
    assert.deepEqual(pedidos, { 1: 'preparando', 2: 'cancelado', 3: 'preparando' });
    assert.deepEqual(emitidos, [[1, 'preparando', 'aprobado']]);
    assert.deepEqual(avisados, ['pedido_estado']);
    assert.equal(tareas, 1);
    assert.ok(historial.every((h) => h.usuarioId === null && h.observacion === 'Avance automático'));
});
