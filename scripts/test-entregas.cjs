// Pruebas de la entrega simulada y del chat de un pedido (sin PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DeliveryService } = require('../services/sales/src/services/DeliveryService');
const { calcularRecorrido, recargoCentavos } = require('../services/sales/src/domain/delivery/reparto');
const { trazarRuta, posicionEn, distanciaKm } = require('../services/sales/src/domain/delivery/ruta');

const TIENDA = { lat: -0.18, lng: -78.48, zona: 'America/Guayaquil' };
const ORIGEN = { lat: TIENDA.lat, lng: TIENDA.lng };
const DUENO = { id: 5, rol: 'cliente' };
const ADMIN = { id: 1, rol: 'administrador' };

function preparar(estado = 'pendiente', actualizado = Date.now()) {
    const pedido = { id: '7', usuario_id: '5', nombre_cliente: 'Ana', estado, actualizado_en: new Date(actualizado) };
    const chat = [];
    const emitidos = [];
    const avisosLeidos = [];
    let entrega = null;
    const service = new DeliveryService({
        tienda: TIENDA,
        orderRepository: { buscar: async (id) => (id === '7' ? pedido : null), bloquear: async () => pedido },
        deliveryRepository: {
            buscar: async () => entrega,
            asegurar: async () => (entrega ??= { repartidor: 'Carlos', tipo_envio: 'hoy', origen_lat: TIENDA.lat, origen_lng: TIENDA.lng, destino_lat: -0.2, destino_lng: -78.46, recargo: '0.00', destino_elegido: true, tramo_desde: null }),
            cambiarDestino: async ({ origen, destino, recargo, enCamino }) => (entrega = {
                ...entrega, origen_lat: origen.lat, origen_lng: origen.lng, destino_lat: destino.lat, destino_lng: destino.lng,
                recargo: (Number(entrega.recargo) + Number(recargo)).toFixed(2), destino_elegido: true, tramo_desde: enCamino ? new Date() : null
            }),
            enCaminoSinLlegar: async () => (pedido.estado === 'enviado' && !entrega?.llego_en ? ['7'] : []),
            marcarLlegada: async () => { entrega.llego_en = new Date(); },
            mensajes: async () => [...chat],
            crearMensaje: async (m) => { const nuevo = { id: chat.length + 1, leido_en: null, ...m }; chat.push(nuevo); return nuevo; },
            marcarMensajesLeidos: async ({ autor, hastaId }) => chat.filter((m) => m.autor === autor && m.id <= Number(hastaId) && !m.leido_en).map((m) => { m.leido_en = new Date(); }).length
        },
        noticeRepository: { crear: async (a) => a, crearVarios: async (a) => a, marcarChatLeido: async ({ usuarioId }) => { avisosLeidos.push(usuarioId); } },
        transactions: { run: (_n, fn) => fn({}) },
        notifier: { entregaActualizada: () => emitidos.push('entrega'), repartosActualizados() {}, mensajesCreados: (_p, m) => emitidos.push(...m.map((x) => x.autor)), mensajesLeidos: (_p, { autor }) => emitidos.push('leido:' + autor), avisosCreados: (a) => emitidos.push(...a.map((x) => x.tipo)) },
        logger: { info() {} }
    });
    return { service, pedido, emitidos, chat, avisosLeidos };
}
const es = (status) => (error) => error.status === status || error.statusCode === status;

test('la ruta empieza en el origen, termina en el destino y avanza', () => {
    const destino = { lat: -0.2, lng: -78.46 };
    const ruta = trazarRuta(ORIGEN, destino);
    assert.deepEqual(posicionEn(ruta, 0), ORIGEN);
    assert.deepEqual(posicionEn(ruta, 2), destino);
    assert.ok(distanciaKm(posicionEn(ruta, 0.8), destino) < distanciaKm(posicionEn(ruta, 0.3), destino));
    assert.deepEqual(posicionEn(trazarRuta(ORIGEN, ORIGEN), 0.5), ORIGEN);
    assert.equal(recargoCentavos(TIENDA, { lat: 1, lng: -78 }), 500, 'el recargo tiene tope');
});

test('el repartidor sale con el pedido enviado y termina en el destino', () => {
    const entrega = { origen_lat: 0, origen_lng: 0, destino_lat: 0.02, destino_lng: 0.02, tramo_desde: null };
    const en = (estado, ahora) => calcularRecorrido(entrega, { estado, actualizado_en: new Date(1000) }, ahora);
    assert.equal(en('preparando', 99_000).transcurrido, 0);
    assert.equal(en('enviado', 31_000).transcurrido, 30);
    assert.deepEqual(en('enviado', 9e9).posicion, { lat: 0.02, lng: 0.02 });
    assert.deepEqual(en('entregado', 0).posicion, { lat: 0.02, lng: 0.02 });
});

test('corregir la dirección antes de preparar es gratis; después suma recargo y en camino parten de donde va', async () => {
    const { service, pedido, emitidos } = preparar();
    const lugar = { lat: -0.19, lng: -78.47 };
    assert.equal((await service.cambiarDestino({ pedidoId: '7', destino: lugar, usuario: DUENO })).recargo, '0.00');
    pedido.estado = 'preparando';
    const otro = { lat: -0.2, lng: -78.47 };
    const { recargo } = await service.cotizar('7', otro, DUENO);
    assert.ok(Number(recargo) > 1);
    pedido.estado = 'enviado';
    pedido.actualizado_en = new Date(Date.now() - 30_000);
    const final = await service.cambiarDestino({ pedidoId: '7', destino: otro, usuario: DUENO });
    assert.equal(final.recargo, recargo);
    assert.notDeepEqual(final.ruta[0], ORIGEN);
    assert.ok(final.transcurrido_segundos < 2);
    assert.deepEqual(emitidos.slice(0, 3), ['entrega', 'cambio_entrega', 'entrega']);
    await assert.rejects(service.cambiarDestino({ pedidoId: '7', destino: { lat: 10, lng: 10 }, usuario: DUENO }), es(400));
});

test('chat: solo escriben el cliente y la tienda, y cada uno sabe si lo leyeron', async () => {
    const { service, pedido, emitidos, chat, avisosLeidos } = preparar();
    const decir = (texto, usuario = DUENO) => service.enviarMensaje({ pedidoId: '7', texto, usuario });
    const leer = (hastaId, usuario) => service.marcarLeidos({ pedidoId: '7', hastaId, usuario });
    assert.equal((await decir('¿Dónde está mi pedido?')).length, 1, 'nadie responde solo');
    assert.deepEqual(emitidos, ['cliente', 'mensaje_pedido'], 'siempre avisa a la tienda');
    await decir('Tengo una EMERGENCIA');
    assert.equal(emitidos.at(-1), 'emergencia');
    await leer('1', ADMIN);
    assert.deepEqual(chat.map((m) => Boolean(m.leido_en)), [true, false], 'solo hasta donde leyó');
    assert.equal(emitidos.at(-1), 'leido:cliente');
    await decir('Ya sale, llega en 5 minutos', ADMIN);
    assert.equal(chat.at(-1).autor, 'tienda');
    assert.equal(emitidos.at(-1), 'mensaje_tienda');
    await leer('3', DUENO);
    assert.ok(chat[2].leido_en && !chat[1].leido_en, 'nadie marca como leído lo propio');
    assert.deepEqual(avisosLeidos, [null, DUENO.id]);
    const antes = emitidos.length;
    await leer('3', DUENO);
    assert.equal(emitidos.length, antes, 'sin cambios no se avisa');
    await assert.rejects(leer('3', { id: 9, rol: 'cliente' }), es(403));
    await assert.rejects(decir('hola', { id: 9, rol: 'cliente' }), es(403));
    await assert.rejects(service.obtener('7', { id: 9, rol: 'cliente' }), es(403));
    await assert.rejects(service.obtener('8', DUENO), es(404));
    pedido.estado = 'entregado';
    await assert.rejects(decir('hola'), es(409));
    await assert.rejects(service.cambiarDestino({ pedidoId: '7', destino: TIENDA, usuario: DUENO }), es(409));
});

test('la llegada se avisa una sola vez, al cliente y a la tienda', async () => {
    const { service, pedido, emitidos, chat } = preparar('enviado');
    await service.avisarLlegadas();
    assert.deepEqual(emitidos, [], 'todavía va en camino');
    pedido.actualizado_en = new Date(Date.now() - 600_000);
    await service.avisarLlegadas();
    await service.avisarLlegadas();
    assert.deepEqual(emitidos, ['entrega', 'llegada', 'llegada']);
    assert.equal(chat.length, 0, 'en el chat solo escriben personas');
});
