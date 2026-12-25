// Pruebas del pago simulado (Sales) con las rutas reales y un pool en memoria.
// No conecta a PostgreSQL ni usa datos reales. Verifica: aprobado, rechazado, idempotencia,
// total calculado en el servidor, acceso a pagos ajenos, tarjetas no permitidas y reembolso simulado.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { authHeader } = require('./test-tokens.cjs');
const { assertHttpError } = require('./assert-http-error.cjs');
const { createMemoryServer } = require('../tests/support/memory-server.cjs');
const { validarTarjeta, luhnValido, TARJETAS_PRUEBA } = require('../services/sales/src/domain/payment/SimulatedCardGateway');

const VISA_OK = { numero: '4242 4242 4242 4242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' };
const VISA_RECHAZO = { ...VISA_OK, numero: '4000 0000 0000 0002' };

test('tarjetas de prueba: Luhn, vencimiento, CVV y rechazo de tarjetas que no son de prueba', () => {
    for (const t of TARJETAS_PRUEBA) assert.ok(luhnValido(t.numero), t.numero);
    const ahora = new Date('2026-12-14T00:00:00Z');
    assert.equal(validarTarjeta(VISA_OK, ahora).ultimos4, '4242');
    assert.throws(() => validarTarjeta({ ...VISA_OK, numero: '4242424242424241' }, ahora), /no es válido/);
    // Número válido por Luhn pero real/no listado: se rechaza sin procesarlo.
    assert.throws(() => validarTarjeta({ ...VISA_OK, numero: '4111111111111111' }, ahora), /Solo se aceptan tarjetas de prueba/);
    assert.throws(() => validarTarjeta({ ...VISA_OK, vencimiento: '11/26' }, ahora), /vencida/);
    assert.doesNotThrow(() => validarTarjeta({ ...VISA_OK, vencimiento: '12/26' }, ahora));
    assert.throws(() => validarTarjeta({ ...VISA_OK, vencimiento: '13/30' }, ahora), /MM\/AA/);
    assert.throws(() => validarTarjeta({ ...VISA_OK, cvv: '12' }, ahora), /3 dígitos/);
    assert.throws(() => validarTarjeta({ ...VISA_OK, numero: '378282246310005', cvv: '123' }, ahora), /4 dígitos/);
    assert.throws(() => validarTarjeta({ ...VISA_OK, titular: '' }, ahora), /titular/);
});

test('checkout simulado: aprobado, rechazado, idempotencia, permisos y reembolso', { timeout: 15000 }, async (t) => {
    const server = await createMemoryServer();
    t.after(() => server.close());
    const pagar = (body, { rol = 'cliente', clave = randomUUID() } = {}) => fetch(`${server.url}/api/pagos/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(clave ? { 'Idempotency-Key': clave } : {}), ...authHeader(rol) },
        body: JSON.stringify(body)
    });
    const get = (ruta, rol) => fetch(`${server.url}/api${ruta}`, { headers: authHeader(rol) });
    const compra = (tarjeta, extra = {}) => ({ nombre_cliente: 'Cliente Prueba', items: [{ variante_id: 1, cantidad: 2 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta, ...extra });

    await t.test('lista pública de tarjetas de prueba', async () => {
        const r = await get('/pagos/tarjetas-prueba');
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.simulado, true);
        assert.ok(body.tarjetas.some((x) => x.resultado === 'aprobado'));
        assert.ok(body.tarjetas.some((x) => x.resultado === 'rechazado'));
    });

    await t.test('requiere sesión e Idempotency-Key', async () => {
        await assertHttpError(await pagar(compra(VISA_OK), { rol: null }), 401);
        await assertHttpError(await pagar(compra(VISA_OK), { clave: null }), 400);
        await assertHttpError(await pagar(compra(VISA_OK), { clave: 'no-es-uuid' }), 400);
        assert.equal(server.state.stock, 8);
    });

    await t.test('tarjeta no de prueba: 400 sin registrar pago ni tocar stock', async () => {
        await assertHttpError(await pagar(compra({ ...VISA_OK, numero: '4111111111111111' })), 400);
        assert.equal(server.state.payments.length, 0);
        assert.equal(server.state.stock, 8);
    });

    let referenciaRechazada;
    await t.test('rechazado: 402, sin pedido y sin descontar stock', async () => {
        const r = await pagar(compra(VISA_RECHAZO));
        const body = await assertHttpError(r, 402);
        assert.equal(body.pago.estado, 'rechazado');
        assert.equal(body.pago.pedido_id, null);
        assert.equal(body.pago.ultimos4, '0002');
        assert.equal(body.pago.simulado, true);
        assert.ok(!JSON.stringify(body).includes('4000000000000002'), 'no devuelve el número completo');
        assert.equal(server.state.orders.length, 0);
        assert.equal(server.state.stock, 8);
        referenciaRechazada = body.pago.referencia;
    });

    let pedidoId;
    let referencia;
    const clave = randomUUID();
    await t.test('aprobado: pedido, pago y stock en una transacción; total calculado en el servidor', async () => {
        // El navegador intenta fijar un total y un precio: el servidor los ignora.
        const r = await pagar(compra(VISA_OK, { total: '0.01', items: [{ variante_id: 1, cantidad: 2, precio: '0.01' }] }), { clave });
        assert.equal(r.status, 201);
        const body = await r.json();
        assert.equal(body.pago.estado, 'aprobado');
        assert.equal(body.pago.monto, '30.00'); // 2 × 15.00 del catálogo
        assert.equal(body.pedido.total, '30.00');
        assert.equal(body.pedido.estado, 'pendiente');
        assert.equal(body.pedido.estado_pago, 'aprobado');
        assert.equal(body.pago.marca, 'visa');
        assert.equal(server.state.stock, 6);
        assert.equal(server.state.log.at(-1), 'COMMIT');
        pedidoId = body.pedido.id;
        referencia = body.pago.referencia;
    });

    await t.test('doble clic / reintento con la misma clave: no cobra ni descuenta dos veces', async () => {
        const r = await pagar(compra(VISA_OK), { clave });
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.repetido, true);
        assert.equal(body.pago.referencia, referencia);
        assert.equal(server.state.orders.length, 1);
        assert.equal(server.state.stock, 6);
        assert.equal(server.state.payments.filter((p) => p.estado === 'aprobado').length, 1);
    });

    await t.test('sin stock suficiente: 409, rollback y ningún cobro', async () => {
        const r = await pagar(compra(VISA_OK, { items: [{ variante_id: 1, cantidad: 50 }] }));
        const body = await assertHttpError(r, 409);
        assert.match(body.detail, /No se realizó ningún cobro/);
        assert.equal(server.state.log.at(-1), 'ROLLBACK');
        assert.equal(server.state.stock, 6);
        assert.equal(server.state.payments.filter((p) => p.estado === 'aprobado').length, 1);
    });

    await t.test('pagos ajenos: el otro cliente no los ve; el admin sí', async () => {
        await assertHttpError(await get(`/pagos/${referencia}`, 'otroCliente'), 403);
        assert.equal((await get(`/pagos/${referencia}`, 'cliente')).status, 200);
        assert.equal((await get(`/pagos/${referencia}`, 'admin')).status, 200);
        assert.deepEqual(await (await get('/pagos', 'otroCliente')).json(), []);
        const propios = await (await get('/pagos', 'cliente')).json();
        assert.deepEqual(propios.map((p) => p.referencia).sort(), [referencia, referenciaRechazada].sort());
        await assertHttpError(await get('/pagos/SIM-NO-EXISTE-00', 'admin'), 404);
        await assertHttpError(await get('/pagos/invalida', 'admin'), 400);
    });

    await t.test('cancelar el pedido pagado: devuelve stock y marca reembolso simulado', async () => {
        const r = await fetch(`${server.url}/api/pedidos/${pedidoId}/estado`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...authHeader('cliente') },
            body: JSON.stringify({ estado: 'cancelado' })
        });
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.pago.estado, 'reembolsado');
        assert.equal(body.pedido.estado_pago, 'reembolsado');
        assert.equal(server.state.stock, 8);
        assert.equal(server.state.payments.find((p) => p.referencia === referencia).estado, 'reembolsado');
    });
});
