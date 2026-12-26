// Pruebas de los envíos para hoy o mañana y de los viajes con varias paradas (sin PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarEntrega, fechaDeEntrega } = require('../services/sales/src/domain/delivery/envio');
const { ordenarParadas, estimarViaje, trazarViaje } = require('../services/sales/src/domain/delivery/viaje');
const { DispatchService } = require('../services/sales/src/services/DispatchService');
const { OrderService } = require('../services/sales/src/services/OrderService');

const TIENDA = { lat: -0.18, lng: -78.48, zona: 'America/Guayaquil' };
const DATOS = { lat: -0.19, lng: -78.47, direccion: 'Av. Uno 123', telefono: '099 000 0000', tipo_envio: 'manana' };
const parada = (id, lat, fecha = '2026-01-10') => ({ pedido_id: id, destino_lat: lat, destino_lng: -78.48, fecha_entrega: fecha });

test('datos de entrega: obligatorios, dentro de la zona y con la fecha de la tienda', () => {
    assert.equal(validarEntrega(DATOS, TIENDA).tipoEnvio, 'manana');
    for (const cambio of [{ lat: 'x' }, { lat: 40 }, { direccion: ' ' }, { direccion: 5 }, { telefono: 'abc' }, { tipo_envio: 'ayer' }, { tipo_envio: 'toString' }, { referencia: 'x'.repeat(161) }]) {
        assert.throws(() => validarEntrega({ ...DATOS, ...cambio }, TIENDA), { status: 400 }, JSON.stringify(cambio));
    }
    assert.throws(() => validarEntrega(undefined, TIENDA), { status: 400 });
    // 02:00 UTC del 1 de enero todavía es 31 de diciembre en la tienda.
    const madrugada = new Date('2027-01-01T02:00:00Z');
    assert.equal(fechaDeEntrega('hoy', TIENDA.zona, madrugada), '2026-12-31');
    assert.equal(fechaDeEntrega('manana', TIENDA.zona, madrugada), '2027-01-01');
});

test('paradas: siempre la más cercana; el estimado crece con cada una', () => {
    const orden = ordenarParadas(TIENDA, [parada(1, -0.27), parada(2, -0.22), parada(3, -0.19), parada(4, -0.25)]);
    assert.deepEqual(orden.map((p) => p.pedido_id), [3, 2, 4, 1]);
    const [primera, ...resto] = orden;
    const viaje = [{ ...primera, viaje_id: 1, origen_lat: TIENDA.lat, origen_lng: TIENDA.lng, tramo_desde: new Date(0) }, ...resto];
    const { llegadas, regreso } = estimarViaje(viaje, TIENDA, 10_000);
    const segundos = orden.map((p) => llegadas.get(String(p.pedido_id)));
    assert.ok(segundos.every((s, i) => i === 0 || s > segundos[i - 1]) && regreso > segundos.at(-1));
    assert.equal(estimarViaje(viaje, TIENDA, 0).llegadas.get('3') - segundos[0], 10);
});

function tienda() {
    const pedidos = new Map([1, 2, 3].map((id) => [String(id), { id: String(id), usuario_id: String(id + 10), nombre_cliente: 'C' + id, estado: id === 3 ? 'pendiente' : 'preparando' }]));
    const entregas = new Map([['1', parada('1', -0.22)], ['2', parada('2', -0.19)], ['3', parada('3', -0.2)]]);
    const repartidores = new Map([[1, { id: 1, nombre: 'Carlos', vehiculo: 'Moto', placa: 'A1', activo: true, creado_en: new Date() }]]);
    const viajes = new Map();
    const avisos = [];
    const ocupado = (id) => [...viajes.values()].some((v) => v.repartidor_id === id && v.estado !== 'terminado');
    const orderRepository = {
        bloquear: async (id) => pedidos.get(String(id)) ?? null,
        cambiarEstado: async (id, estado) => { pedidos.set(String(id), { ...pedidos.get(String(id)), estado }); return pedidos.get(String(id)); },
        registrarHistorial: async () => {}, estadoDePago: async () => ({})
    };
    const deliveryRepository = {
        buscar: async (id) => entregas.get(String(id)), asegurar: async (id) => entregas.get(String(id)),
        sinConfirmar: async () => [...pedidos.values()].filter((p) => p.estado === 'enviado').map((p) => p.id)
    };
    const noticeRepository = { crearVarios: async (nuevos) => { avisos.push(...nuevos.map((a) => [a.pedidoId ?? null, a.mensaje.split(':')[0]])); return nuevos; } };
    const cambiar = (id, datos) => entregas.set(String(id), { ...entregas.get(String(id)), ...datos });
    const dispatchRepository = {
        repartidores: async () => [...repartidores.values()].map((r) => {
            const v = [...viajes.values()].find((x) => x.repartidor_id === r.id && x.estado !== 'terminado');
            return { ...r, viaje_id: v?.id ?? null, viaje_estado: v?.estado, regreso_lat: v?.regreso_lat, regreso_lng: v?.regreso_lng, regreso_desde: v?.regreso_desde };
        }),
        enTienda: async () => [...pedidos.values()].filter((p) => ['pendiente', 'preparando'].includes(p.estado)),
        bloquearRepartidor: async (id) => repartidores.has(id) ? { ...repartidores.get(id), ocupado: ocupado(id) } : null,
        crearViaje: async (repartidorId) => { const v = { id: viajes.size + 1, repartidor_id: repartidorId, nombre: 'Carlos', estado: 'entregando' }; viajes.set(v.id, v); return v; },
        bloquearViaje: async (id) => viajes.get(id),
        asignar: async ({ pedidoId, viajeId, orden, repartidor }) => cambiar(pedidoId, { viaje_id: viajeId, orden, repartidor: repartidor.nombre, tramo_desde: null }),
        iniciarTramo: async ({ pedidoId, origen }) => cambiar(pedidoId, { origen_lat: origen.lat, origen_lng: origen.lng, tramo_desde: new Date() }),
        paradas: async (viajeId, { soloPendientes } = {}) => [...entregas.values()].filter((e) => e.viaje_id === viajeId)
            .map((e) => ({ ...pedidos.get(String(e.pedido_id)), ...e })).filter((e) => !soloPendientes || e.estado === 'enviado').sort((a, b) => a.orden - b.orden),
        iniciarRegreso: async (id, origen) => Object.assign(viajes.get(id), { estado: 'regresando', regreso_lat: origen.lat, regreso_lng: origen.lng, regreso_desde: new Date() }),
        viajesRegresando: async () => [...viajes.values()].filter((v) => v.estado === 'regresando').map((v) => v.id),
        terminarViaje: async (id) => { viajes.get(id).estado = 'terminado'; }
    };
    const comun = {
        orderRepository, deliveryRepository, noticeRepository, tienda: TIENDA, transactions: { run: (_n, fn) => fn({}) }, logger: { info() {} },
        notifier: { estadoPedidoActualizado() {}, avisosCreados() {}, entregaActualizada() {}, repartosActualizados() {} }
    };
    const dispatch = new DispatchService({ dispatchRepository, ...comun });
    const orders = new OrderService({ dispatchService: dispatch, confirmarSegundos: 1, ...comun });
    const llegar = (id) => cambiar(id, { tramo_desde: new Date(Date.now() - 1e6) });
    return { dispatch, orders, pedidos, entregas, viajes, avisos, llegar };
}
const ADMIN = { id: 1, rol: 'administrador' };
const cliente = (id) => ({ id: id + 10, rol: 'cliente' });

test('un repartidor sale con varios pedidos, los entrega en orden y vuelve a la tienda', async () => {
    const t = tienda();
    const panel = await t.dispatch.despachar({ repartidorId: 1, pedidoIds: ['1', '2'], usuario: ADMIN });
    assert.deepEqual(panel.repartidores[0].viaje.paradas.map((p) => p.pedido_id), [2, 1], 'primero la más cercana');
    assert.deepEqual(t.avisos.toSorted(), [['1', 'Va en camino'], ['2', 'Va en camino']], 'cada cliente recibe el suyo');
    assert.equal((await t.dispatch.turno(t.entregas.get('1'))).antes, 1);

    const recibir = (id) => t.orders.cambiarEstado({ id: String(id), estado: 'entregado', usuario: cliente(id) });
    await assert.rejects(recibir(2), { status: 409 }, 'aún no llega');
    await assert.rejects(recibir(1), { status: 409 }, 'está atendiendo a otro cliente');
    t.llegar(2);
    await recibir(2);
    assert.deepEqual(t.avisos.at(-1), ['1', 'Tu entrega es la siguiente']);
    assert.equal(t.entregas.get('1').origen_lat, -0.19, 'sigue desde la casa anterior');

    // El cliente 1 no confirma: se da por recibido y el repartidor regresa.
    await t.orders.confirmarVencidas();
    assert.equal(t.pedidos.get('1').estado, 'enviado', 'sin llegar no se confirma solo');
    t.llegar(1);
    await t.orders.confirmarVencidas();
    assert.equal(t.pedidos.get('1').estado, 'entregado');
    assert.equal((await t.dispatch.panel()).repartidores[0].estado, 'regresando');
    await t.dispatch.finalizarRegresos();
    assert.equal(t.viajes.get(1).estado, 'regresando', 'todavía viene en camino');
    t.viajes.get(1).regreso_desde = new Date(0);
    await t.dispatch.finalizarRegresos();
    assert.equal((await t.dispatch.panel()).repartidores[0].estado, 'en_tienda');
    assert.deepEqual(t.avisos.at(-1), [null, 'Repartidor disponible']);
});

test('camino del viaje: tienda, paradas en orden y regreso, con lo recorrido marcado', () => {
    const enCurso = { origen_lat: TIENDA.lat, origen_lng: TIENDA.lng, tramo_desde: new Date() };
    const [una, dos] = [{ ...parada('1', -0.19), ...enCurso, estado: 'enviado' }, { ...parada('2', -0.22), tramo_desde: null, estado: 'enviado' }];
    const resumen = (tramos) => tramos.map((t) => [t.pedido_id, t.estado, t.ruta[0].lat, t.ruta.at(-1).lat]);
    assert.deepEqual(resumen(trazarViaje([una, dos], TIENDA)), [[1, 'actual', -0.18, -0.19], [2, 'pendiente', -0.19, -0.22], [null, 'pendiente', -0.22, -0.18]]);
    const entregadas = [{ ...una, estado: 'entregado' }, { ...dos, ...enCurso, origen_lat: -0.19, estado: 'entregado' }];
    assert.deepEqual(resumen(trazarViaje(entregadas, TIENDA, { lat: -0.22, lng: -78.48 })), [[1, 'hecho', -0.18, -0.19], [2, 'hecho', -0.19, -0.22], [null, 'actual', -0.22, -0.18]]);
    // Entregada antes de su turno: no se dibuja un camino que nadie hizo.
    assert.deepEqual(trazarViaje([una, { ...dos, estado: 'entregado' }], TIENDA).map((t) => t.pedido_id), [1, null]);
});

test('no sale un repartidor ocupado ni un pedido que no está listo', async () => {
    const t = tienda();
    const salir = (pedidoIds, repartidorId = 1) => t.dispatch.despachar({ repartidorId, pedidoIds, usuario: ADMIN });
    await assert.rejects(salir(['3']), { status: 409 });
    await assert.rejects(salir(['99']), { status: 404 });
    await assert.rejects(salir(['1'], 5), { status: 404 });
    t.entregas.set('2', { ...t.entregas.get('2'), fecha_entrega: '2999-01-01' });
    await assert.rejects(salir(['1', '2']), { status: 409 }, 'uno es para otro día');
    const panel = await t.dispatch.panel();
    assert.deepEqual([panel.por_preparar.length, panel.por_despachar.length], [1, 2]);
    await salir(['1']);
    t.entregas.set('2', parada('2', -0.19));
    await assert.rejects(salir(['2']), { status: 409 }, 'el repartidor ya salió');
});
