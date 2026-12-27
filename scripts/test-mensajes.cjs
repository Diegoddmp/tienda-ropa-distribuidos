// Pruebas de los mensajes entre cada cliente y la tienda (sin PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ChatService } = require('../services/sales/src/services/ChatService');

const ANA = { id: 5, rol: 'cliente', nombre: 'Ana' };
const LUIS = { id: 6, rol: 'cliente', nombre: 'Luis' };
const ADMIN = { id: 1, rol: 'administrador', nombre: 'Admin' };

function preparar() {
    const guardados = [];
    const emitidos = [];
    const avisosLeidos = [];
    const service = new ChatService({
        chatRepository: {
            mensajes: async (usuarioId) => guardados.filter((m) => String(m.usuario_id) === String(usuarioId)),
            conversaciones: async () => [],
            crear: async ({ usuarioId, autor, texto, nombreCliente }) => {
                const nuevo = { id: guardados.length + 1, usuario_id: usuarioId, autor, texto, nombre_cliente: nombreCliente, leido_en: null };
                guardados.push(nuevo);
                return nuevo;
            },
            marcarLeidos: async ({ usuarioId, autor, hastaId }) => guardados
                .filter((m) => String(m.usuario_id) === String(usuarioId) && m.autor === autor && m.id <= Number(hastaId) && !m.leido_en)
                .map((m) => { m.leido_en = new Date(); }).length
        },
        noticeRepository: { crearVarios: async (a) => a, marcarChatLeido: async (datos) => { avisosLeidos.push(datos); } },
        transactions: { run: (_n, fn) => fn({}) },
        notifier: {
            mensajesCreados: (cliente, m) => emitidos.push(...m.map((x) => `${x.autor}@${cliente}`)),
            mensajesLeidos: (cliente, { autor }) => emitidos.push(`leido:${autor}@${cliente}`),
            avisosCreados: (a) => emitidos.push(...a.map((x) => x.tipo))
        },
        logger: { info() {} }
    });
    return { service, guardados, emitidos, avisosLeidos };
}
const es = (status) => (error) => error.status === status || error.statusCode === status;

test('cada cliente tiene una sola conversación con la tienda, sin necesitar un pedido', async () => {
    const { service, guardados, emitidos } = preparar();
    assert.equal((await service.enviar({ texto: '¿Tienen talla M?', usuario: ANA })).length, 1, 'nadie responde solo');
    assert.deepEqual(emitidos, ['cliente@5', 'mensaje_pedido'], 'la tienda recibe el aviso');
    assert.equal(guardados[0].nombre_cliente, 'Ana');
    await service.enviar({ texto: 'Sí, la tenemos', usuario: ADMIN, clienteId: '5' });
    assert.deepEqual(emitidos.slice(-2), ['tienda@5', 'mensaje_tienda'], 'Ana recibe el aviso');
    await service.enviar({ texto: 'Hola', usuario: LUIS });
    assert.deepEqual((await service.mensajes(ANA)).map((m) => m.texto), ['¿Tienen talla M?', 'Sí, la tenemos'], 'Ana no ve lo de Luis');
    assert.equal((await service.mensajes(ADMIN, '6')).length, 1, 'la tienda ve la de Luis');
    await service.enviar({ texto: 'Tengo una EMERGENCIA', usuario: ANA });
    assert.equal(emitidos.at(-1), 'emergencia');
});

test('cada uno sabe si leyeron su mensaje y nadie marca como leído lo propio', async () => {
    const { service, guardados, emitidos, avisosLeidos } = preparar();
    await service.enviar({ texto: 'uno', usuario: ANA });
    await service.enviar({ texto: 'dos', usuario: ANA });
    await service.marcarLeidos({ hastaId: '1', usuario: ADMIN, clienteId: '5' });
    assert.deepEqual(guardados.map((m) => Boolean(m.leido_en)), [true, false], 'solo hasta donde leyó');
    assert.equal(emitidos.at(-1), 'leido:cliente@5');
    await service.marcarLeidos({ hastaId: '2', usuario: ANA });
    assert.ok(!guardados[1].leido_en, 'Ana no lee lo que ella escribió');
    assert.deepEqual(avisosLeidos, [{ clienteId: '5', usuarioId: null }, { clienteId: 5, usuarioId: 5 }]);
    const antes = emitidos.length;
    await service.marcarLeidos({ hastaId: '2', usuario: ANA });
    assert.equal(emitidos.length, antes, 'sin cambios no se avisa');
});

test('un cliente no puede leer ni escribir en la conversación de otro', async () => {
    const { service } = preparar();
    await assert.rejects(service.mensajes(LUIS, '5'), es(403));
    await assert.rejects(service.enviar({ texto: 'hola', usuario: LUIS, clienteId: '5' }), es(403));
    await assert.rejects(service.marcarLeidos({ hastaId: '1', usuario: LUIS, clienteId: '5' }), es(403));
    await assert.rejects(service.mensajes(ADMIN, '1'), es(400), 'la tienda no conversa consigo misma');
});
