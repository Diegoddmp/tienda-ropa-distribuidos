// Pruebas del horario de entregas y de los viajes con varias paradas (sin PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarEntrega } = require('../services/sales/src/domain/delivery/envio');
const { planificarEntrega, enJornada, cuandoSale } = require('../services/sales/src/domain/delivery/horario');
const { minutosEstimados, COBERTURA_KM, PREPARACION_MIN, EXPRES_MAX_MIN } = require('../services/sales/src/domain/delivery/reparto');
const { ordenarParadas, estimarViaje, trazarViaje } = require('../services/sales/src/domain/delivery/viaje');
const { caminoMasCorto, ordenOptimo, redDeCalles } = require('../services/sales/src/domain/delivery/calles');
const { DispatchService } = require('../services/sales/src/services/DispatchService');
const { OrderService } = require('../services/sales/src/services/OrderService');

const TIENDA = { lat: -0.18, lng: -78.48, zona: 'America/Guayaquil', horarioLibre: false };
const DATOS = { lat: -0.19, lng: -78.47, direccion: 'Av. Uno 123', telefono: '099 000 0000' };
const parada = (id, lat, fecha = '2026-01-10') => ({ pedido_id: id, destino_lat: lat, destino_lng: -78.48, fecha_entrega: fecha });

test('datos de entrega: obligatorios, dentro de la ciudad; normal por defecto y exprés solo en su horario', () => {
    const martes10 = new Date('2026-12-29T15:00:00Z'); // 10:00 en Quito
    const martes16 = new Date('2026-12-29T21:00:00Z'); // 16:00 en Quito
    const normal = validarEntrega(DATOS, TIENDA, martes10);
    assert.deepEqual([normal.tipoEnvio, normal.fechaEntrega, normal.inmediata], ['manana', '2026-12-30', false], 'sin clic, sale al día siguiente');
    const expres = validarEntrega({ ...DATOS, tipo_envio: 'expres' }, TIENDA, martes10);
    assert.deepEqual([expres.tipoEnvio, expres.fechaEntrega, expres.inmediata], ['hoy', '2026-12-29', true]);
    assert.ok(expres.minutos > PREPARACION_MIN && expres.minutos < 60);
    // Activó el exprés a tiempo pero pagó tarde: se rechaza antes de cobrar, no se cambia el día a escondidas.
    assert.throws(() => validarEntrega({ ...DATOS, tipo_envio: 'expres' }, TIENDA, martes16), { status: 409 });
    for (const cambio of [{ lat: 'x' }, { lat: 40 }, { lat: -0.35 }, { direccion: ' ' }, { direccion: 5 }, { telefono: 'abc' }, { tipo_envio: 'hoy' }, { tipo_envio: 'toString' }, { referencia: 'x'.repeat(161) }]) {
        assert.throws(() => validarEntrega({ ...DATOS, ...cambio }, TIENDA, martes10), { status: 400 }, JSON.stringify(cambio));
    }
    assert.throws(() => validarEntrega(undefined, TIENDA), { status: 400 });
});

test('horario: exprés de 9 a 15 (lunes a sábado); normal, la siguiente jornada sin domingos', () => {
    const quito = (fechaHora) => new Date(`${fechaHora}-05:00`);
    const plan = (fechaHora, tipo = 'normal', libre = false) => planificarEntrega(TIENDA.zona, { libre, tipo }, quito(fechaHora));
    // 2026-12-26 es sábado; 2026-12-27, domingo; 2026-12-28, lunes.
    assert.deepEqual(['2026-12-28T08:59', '2026-12-28T09:00', '2026-12-28T14:59', '2026-12-28T15:00', '2026-12-27T11:00']
        .map((t) => plan(t, 'expres')?.fechaEntrega ?? null), [null, '2026-12-28', '2026-12-28', null, null]);
    assert.deepEqual(plan('2026-12-28T10:00'), { fechaEntrega: '2026-12-29', tipoEnvio: 'manana', inmediata: false });
    assert.equal(plan('2026-12-26T12:00').fechaEntrega, '2026-12-28', 'normal del sábado sale el lunes');
    assert.equal(plan('2026-12-27T11:00').fechaEntrega, '2026-12-28');
    // Fin de año: la fecha es la de Quito, no la UTC del servidor (31/12 jueves → 01/01 viernes).
    assert.equal(planificarEntrega(TIENDA.zona, {}, new Date('2027-01-01T02:00:00Z')).fechaEntrega, '2027-01-01');
    assert.deepEqual(plan('2026-12-27T03:00', 'normal', true), { fechaEntrega: '2026-12-27', tipoEnvio: 'hoy', inmediata: false }, 'demostración');
    assert.equal(plan('2026-12-27T03:00', 'expres', true).inmediata, true);
    assert.deepEqual(['2026-12-28T07:59', '2026-12-28T08:00', '2026-12-28T15:59', '2026-12-28T16:00', '2026-12-27T10:00']
        .map((t) => enJornada(TIENDA.zona, {}, quito(t))), [false, true, true, false, false]);
    assert.equal(cuandoSale('2026-12-28', TIENDA.zona, quito('2026-12-26T17:00')), 'el lunes 28/12');
    assert.equal(cuandoSale('2026-12-29', TIENDA.zona, quito('2026-12-28T17:00')), 'mañana');
});

test('estimado: preparación + camino más corto por calles; el exprés solo se promete si llega en menos de 1 hora', () => {
    // Sin moverse solo queda la preparación (y llegar de la puerta a la calle).
    assert.ok(minutosEstimados(TIENDA, TIENDA) <= PREPARACION_MIN + 2);
    const martes10 = new Date('2026-12-29T15:00:00Z');
    const centro = { ...DATOS, lat: -0.22, lng: -78.5125, tipo_envio: 'expres' }; // Centro Histórico
    const sur = { ...DATOS, lat: -0.2797, lng: -78.5578, tipo_envio: 'expres' }; // Chillogallo: dentro de la ciudad, pero lejos
    assert.ok(validarEntrega(centro, TIENDA, martes10).minutos <= EXPRES_MAX_MIN);
    assert.ok(minutosEstimados(TIENDA, sur) > EXPRES_MAX_MIN);
    assert.throws(() => validarEntrega(sur, TIENDA, martes10), { status: 409 }, 'exprés a más de 1 hora');
    assert.equal(validarEntrega({ ...sur, tipo_envio: 'normal' }, TIENDA, martes10).fechaEntrega, '2026-12-30', 'con envío normal sí llega');
    assert.ok(COBERTURA_KM >= 15, 'cubre Quito urbano de sur a norte');
});

test('Dijkstra en las calles reales: nunca atraviesa manzanas y respeta los sentidos únicos', () => {
    const red = redDeCalles();
    const centro = { lat: -0.2200, lng: -78.5125 };
    const camino = caminoMasCorto(TIENDA, centro);
    assert.deepEqual([camino.puntos[0], camino.puntos.at(-1)], [{ lat: TIENDA.lat, lng: TIENDA.lng }, centro], 'empieza y termina en los lugares pedidos');
    assert.ok(camino.km > 5 && camino.minutos > 15 && camino.minutos < 60, `${camino.km.toFixed(1)} km, ${camino.minutos.toFixed(0)} min`);
    // Cada punto intermedio es una esquina o curva de una calle de OpenStreetMap: la moto no corta camino.
    const nodos = new Set();
    for (let v = 0; v < red.n; v++) nodos.add(`${red.lat[v]},${red.lng[v]}`);
    assert.ok(camino.puntos.slice(1, -1).every((p) => nodos.has(`${Math.round(p.lat * 1e6)},${Math.round(p.lng * 1e6)}`)));
    // Sentido único: busca un tramo u→v sin v→u. Ir de v a u obliga a dar la vuelta (más que el tramo directo).
    let u = -1, w = -1;
    for (let x = 0; x < red.n && u === -1; x++) {
        for (let k = red.inicio[x]; k < red.inicio[x + 1]; k++) {
            const y = red.destino[k];
            let vuelta = false;
            for (let j = red.inicio[y]; j < red.inicio[y + 1]; j++) if (red.destino[j] === x) vuelta = true;
            if (!vuelta && red.decimas[k] > 100) { u = x; w = y; break; }
        }
    }
    const lugar = (v) => ({ lat: red.lat[v] / 1e6, lng: red.lng[v] / 1e6 });
    const ida = caminoMasCorto(lugar(u), lugar(w)), contra = caminoMasCorto(lugar(w), lugar(u));
    assert.ok(contra.minutos > ida.minutos, `en contra (${contra.minutos.toFixed(2)} min) tarda más que a favor (${ida.minutos.toFixed(2)} min)`);
    assert.equal(caminoMasCorto(TIENDA, centro), camino, 'se guarda en caché');
    assert.equal(caminoMasCorto({ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }).puntos.length, 2, 'fuera de Quito va en línea recta');
});

test('orden de entrega: Held-Karp da la vuelta más corta entre TODAS las combinaciones', () => {
    const casas = [[-0.25, -78.48], [-0.19, -78.49], [-0.22, -78.50], [-0.13, -78.48], [-0.21, -78.47], [-0.16, -78.51]].map(([lat, lng]) => ({ lat, lng }));
    const t = (a, b) => caminoMasCorto(a, b).minutos;
    const vuelta = (orden) => orden.reduce((suma, k, i) => suma + t(i ? casas[orden[i - 1]] : TIENDA, casas[k]), 0) + t(casas[orden.at(-1)], TIENDA);
    const permutar = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutar([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
    const mejor = Math.min(...permutar(casas.map((_, k) => k)).map(vuelta)); // 720 vueltas probadas a mano
    const orden = ordenOptimo(TIENDA, casas);
    assert.equal(new Set(orden).size, casas.length, 'visita cada casa una vez');
    assert.ok(Math.abs(vuelta(orden) - mejor) < 1e-9, `${vuelta(orden)} = ${mejor}`);
});

test('paradas: en orden óptimo; el estimado crece con cada una', () => {
    const orden = ordenarParadas(TIENDA, [parada(1, -0.27), parada(2, -0.22), parada(3, -0.19), parada(4, -0.25)]);
    assert.deepEqual(orden.map((p) => p.pedido_id).toSorted(), [1, 2, 3, 4], 'todas, una vez');
    const [primera, ...resto] = orden;
    const viaje = [{ ...primera, viaje_id: 1, origen_lat: TIENDA.lat, origen_lng: TIENDA.lng, tramo_desde: new Date(0) }, ...resto];
    const { llegadas, regreso } = estimarViaje(viaje, TIENDA, 10_000);
    const segundos = orden.map((p) => llegadas.get(String(p.pedido_id)));
    assert.ok(segundos.every((s, i) => i === 0 || s > segundos[i - 1]) && regreso > segundos.at(-1));
    assert.equal(estimarViaje(viaje, TIENDA, 0).llegadas.get(String(orden[0].pedido_id)) - segundos[0], 10, 'el reloj descuenta lo ya recorrido');
});

function tienda({ libre = true, reloj } = {}) {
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
        viajeActivo: async (repartidorId) => [...viajes.values()].find((v) => v.repartidor_id === repartidorId && v.estado !== 'terminado') ?? null,
        reordenar: async (pedidoId, orden) => cambiar(pedidoId, { orden }),
        asignar: async ({ pedidoId, viajeId, orden, repartidor }) => cambiar(pedidoId, { viaje_id: viajeId, orden, repartidor: repartidor.nombre, tramo_desde: null }),
        iniciarTramo: async ({ pedidoId, origen }) => cambiar(pedidoId, { origen_lat: origen.lat, origen_lng: origen.lng, tramo_desde: new Date() }),
        paradas: async (viajeId, { soloPendientes } = {}) => [...entregas.values()].filter((e) => e.viaje_id === viajeId)
            .map((e) => ({ ...pedidos.get(String(e.pedido_id)), ...e })).filter((e) => !soloPendientes || e.estado === 'enviado').sort((a, b) => a.orden - b.orden),
        iniciarRegreso: async (id, origen) => Object.assign(viajes.get(id), { estado: 'regresando', regreso_lat: origen.lat, regreso_lng: origen.lng, regreso_desde: new Date() }),
        viajesRegresando: async () => [...viajes.values()].filter((v) => v.estado === 'regresando').map((v) => v.id),
        terminarViaje: async (id) => { viajes.get(id).estado = 'terminado'; }
    };
    const comun = {
        // Sin horario: estas pruebas despachan a cualquier hora del día en que se corran.
        orderRepository, deliveryRepository, noticeRepository, tienda: { ...TIENDA, horarioLibre: libre }, transactions: { run: (_n, fn) => fn({}) }, logger: { info() {} },
        notifier: { estadoPedidoActualizado() {}, avisosCreados() {}, entregaActualizada() {}, repartosActualizados() {} }
    };
    const dispatch = new DispatchService({ dispatchRepository, ...comun, ...(reloj && { reloj }) });
    const orders = new OrderService({ dispatchService: dispatch, confirmarSegundos: 1, ...comun });
    const llegar = (id) => cambiar(id, { tramo_desde: new Date(Date.now() - 1e6) });
    return { dispatch, orders, pedidos, entregas, viajes, avisos, llegar };
}
const ADMIN = { id: 1, rol: 'administrador' };
const cliente = (id) => ({ id: id + 10, rol: 'cliente' });

test('un repartidor sale con varios pedidos, los entrega en orden y vuelve a la tienda', async () => {
    const t = tienda();
    const panel = await t.dispatch.despachar({ repartidorId: 1, pedidoIds: ['1', '2'], usuario: ADMIN });
    // El orden es el óptimo por calles (no siempre «la más cercana primero»: cuentan los sentidos únicos).
    const optimo = ordenarParadas(TIENDA, [t.entregas.get('1'), t.entregas.get('2')]).map((p) => Number(p.pedido_id));
    assert.deepEqual(panel.repartidores[0].viaje.paradas.map((p) => p.pedido_id), optimo, 'en orden óptimo');
    assert.deepEqual(t.avisos.toSorted(), [['1', 'Va en camino'], ['2', 'Va en camino']], 'cada cliente recibe el suyo');
    const [primero, segundo] = optimo;
    const lat = (id) => t.entregas.get(String(id)).destino_lat;
    assert.equal((await t.dispatch.turno(t.entregas.get(String(segundo)))).antes, 1);

    const recibir = (id) => t.orders.cambiarEstado({ id: String(id), estado: 'entregado', usuario: cliente(id) });
    await assert.rejects(recibir(primero), { status: 409 }, 'aún no llega');
    await assert.rejects(recibir(segundo), { status: 409 }, 'está atendiendo a otro cliente');
    t.llegar(primero);
    await recibir(primero);
    assert.deepEqual(t.avisos.at(-1), [String(segundo), 'Tu entrega es la siguiente']);
    assert.ok(Math.abs(t.entregas.get(String(segundo)).origen_lat - lat(primero)) < 1e-9, 'sigue desde la casa anterior');

    // El segundo cliente no confirma: se da por recibido y el repartidor regresa.
    await t.orders.confirmarVencidas();
    assert.equal(t.pedidos.get(String(segundo)).estado, 'enviado', 'sin llegar no se confirma solo');
    t.llegar(segundo);
    await t.orders.confirmarVencidas();
    assert.equal(t.pedidos.get(String(segundo)).estado, 'entregado');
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
    // Con horario (martes 10:00 en Quito): el de otro día no sale, y fuera de la jornada nada sale.
    const conHorario = (fechaHora) => tienda({ libre: false, reloj: () => new Date(`${fechaHora}-05:00`) });
    const martes = conHorario('2026-12-29T10:00');
    martes.entregas.set('2', { ...martes.entregas.get('2'), fecha_entrega: '2999-01-01' });
    await assert.rejects(martes.dispatch.despachar({ repartidorId: 1, pedidoIds: ['1', '2'], usuario: ADMIN }), { status: 409 }, 'uno es para otro día');
    await assert.rejects(conHorario('2026-12-29T17:00').dispatch.despachar({ repartidorId: 1, pedidoIds: ['1'], usuario: ADMIN }), { status: 409 }, 'fuera de la jornada');
    await assert.rejects(conHorario('2026-12-27T10:00').dispatch.despachar({ repartidorId: 1, pedidoIds: ['1'], usuario: ADMIN }), { status: 409 }, 'domingo');
    t.entregas.set('2', { ...t.entregas.get('2'), fecha_entrega: '2026-01-10' });
    const panel = await t.dispatch.panel();
    assert.deepEqual([panel.por_preparar.length, panel.por_despachar.length], [1, 2]);
    await salir(['1']);
});

test('sumar pedidos a un repartidor en la calle: se recalcula la ruta y se avisa a todos', async () => {
    const t = tienda();
    const salir = (pedidoIds) => t.dispatch.despachar({ repartidorId: 1, pedidoIds, usuario: ADMIN });
    await salir(['1']);
    t.avisos.length = 0;
    const panel = await salir(['2']); // Carlos ya va hacia el pedido 1
    assert.equal(t.entregas.get('2').viaje_id, 1, 'el pedido 2 se sumó al mismo viaje');
    assert.equal(t.pedidos.get('2').estado, 'enviado');
    const paradas = panel.repartidores[0].viaje.paradas.map((p) => p.pedido_id);
    assert.equal(paradas[0], 1, 'la parada a la que ya va no cambia');
    assert.deepEqual(paradas.toSorted(), [1, 2]);
    assert.deepEqual(t.avisos.toSorted(), [['1', 'Ruta actualizada'], ['2', 'Va en camino']], 'el que esperaba sabe que cambió su ruta');
    // Lo que ve el cliente 1: todo el camino y las 2 paradas; la suya marcada, la otra sin datos personales.
    const ruta = await t.dispatch.rutaParaCliente(t.entregas.get('1'));
    assert.deepEqual(ruta.paradas.map((p) => [p.orden, p.tuya]), [[1, true], [2, false]]);
    assert.ok(ruta.paradas.every((p) => !('nombre_cliente' in p) && !('direccion' in p) && !('pedido_id' in p)));
    assert.equal(ruta.camino.length, 3, 'tienda → 1 → 2 → tienda');
    assert.ok(ruta.tramo_actual.ruta.length >= 2);
    // Ya volviendo a la tienda, no se le suman pedidos.
    t.viajes.get(1).estado = 'regresando';
    t.pedidos.set('3', { ...t.pedidos.get('3'), estado: 'preparando' });
    await assert.rejects(salir(['3']), { status: 409 }, 'ya está volviendo');
});
