// Reparto con empleados propios: quién sale, con qué pedidos, en qué orden, y su regreso a la tienda.
// Orden de bloqueo en todos los casos: pedidos → viaje. Evita interbloqueos.
const { AppError } = require('@tienda/shared');
const { OrderStatus } = require('../domain/OrderStatus');
const { calcularRecorrido, calcularTramo } = require('../domain/delivery/reparto');
const { caminoMasCorto, ordenOptimo } = require('../domain/delivery/calles');
const { fechaLocal } = require('../domain/delivery/envio');
const { enJornada, presentarHorario, cuandoSale, TEXTO_HORARIO } = require('../domain/delivery/horario');
const { PARADAS_MAXIMAS, ordenarParadas, estimarViaje, trazarViaje } = require('../domain/delivery/viaje');
const { destinoDe } = require('../domain/delivery/reparto');
const { avisoDeRutaActualizada, avisoDeSalida, avisoDeSiguiente, avisoDeRegreso } = require('../domain/avisos');

const tramoPublico = ({ ruta, duracion, transcurrido }) => ({ ruta, duracion_segundos: duracion, transcurrido_segundos: transcurrido });

class DispatchService {
    // `reloj`: hora actual, inyectable para probar el horario sin esperar al día correcto.
    constructor({ dispatchRepository, orderRepository, deliveryRepository, noticeRepository, transactions, notifier, logger, tienda, reloj = () => new Date() }) {
        this.reloj = reloj;
        this.dispatch = dispatchRepository;
        this.orders = orderRepository;
        this.deliveries = deliveryRepository;
        this.notices = noticeRepository;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
        this.tienda = tienda;
    }

    async panel() {
        const [repartidores, pedidos] = await Promise.all([this.dispatch.repartidores(), this.dispatch.enTienda()]);
        return {
            tienda: { lat: this.tienda.lat, lng: this.tienda.lng, direccion: this.tienda.direccion },
            hoy: fechaLocal(this.tienda.zona),
            horario: presentarHorario(this.tienda.zona, { libre: this.tienda.horarioLibre }),
            paradas_maximas: PARADAS_MAXIMAS,
            por_preparar: pedidos.filter((p) => p.estado === 'pendiente'),
            por_despachar: pedidos.filter((p) => p.estado === 'preparando'),
            repartidores: await Promise.all(repartidores.map((r) => this.#presentar(r)))
        };
    }

    /**
     * Ruta planificada antes de despachar: orden óptimo de las casas y el camino más corto de cada tramo.
     * Los minutos son reales (sin la aceleración de la demostración) e incluyen 1 min por entrega.
     */
    async planificar(pedidoIds, repartidorId = null) {
        const enTienda = new Map((await this.dispatch.enTienda()).map((p) => [String(p.id), p]));
        const nuevas = pedidoIds.map((id) => {
            const pedido = enTienda.get(String(id));
            if (!pedido) throw new AppError(404, `El pedido #${id} ya no está en la tienda`, { action: 'Actualice la lista de repartos.' });
            if (pedido.destino_lat == null) throw new AppError(409, `El pedido #${id} no tiene lugar de entrega`);
            return { ...pedido, pedido_id: Number(pedido.id) };
        });
        const tienda = { lat: this.tienda.lat, lng: this.tienda.lng };
        // Si el repartidor ya está en la calle, la ruta parte de donde va ahora y suma sus paradas pendientes.
        let inicio = tienda, actual = null, previas = [];
        if (repartidorId) {
            const elegido = (await this.dispatch.repartidores()).find((r) => Number(r.id) === Number(repartidorId));
            if (elegido?.viaje_id && elegido.viaje_estado === 'entregando') {
                [actual = null, ...previas] = await this.dispatch.paradas(elegido.viaje_id, { soloPendientes: true });
                if (actual) inicio = calcularRecorrido(actual, actual).posicion;
            }
        }
        const porOrdenar = [...previas, ...nuevas];
        const orden = ordenOptimo(actual ? destinoDe(actual) : tienda, porOrdenar.map(destinoDe), tienda).map((k) => porOrdenar[k]);
        const esNueva = new Set(nuevas.map((e) => String(e.pedido_id)));
        const paradas = [];
        const camino = [];
        let punto = inicio, minutos = 0, km = 0;
        for (const [i, entrega] of [...(actual ? [actual] : []), ...orden].entries()) {
            const destino = destinoDe(entrega);
            const tramo = caminoMasCorto(punto, destino);
            minutos += tramo.minutos;
            km += tramo.km;
            paradas.push({
                orden: i + 1, pedido_id: Number(entrega.pedido_id), nombre_cliente: entrega.nombre_cliente, direccion: entrega.direccion,
                ...destino, llega_min: Math.ceil(minutos), nueva: esNueva.has(String(entrega.pedido_id))
            });
            camino.push({ pedido_id: Number(entrega.pedido_id), ruta: tramo.puntos });
            minutos += 1; // entregar en la puerta
            punto = destino;
        }
        const regreso = caminoMasCorto(punto, tienda);
        camino.push({ pedido_id: null, ruta: regreso.puntos });
        return {
            tienda: { ...tienda, direccion: this.tienda.direccion }, repartidor_en_calle: Boolean(actual), desde: inicio, paradas, camino,
            regreso_min: Math.ceil(minutos + regreso.minutos), km: Math.round((km + regreso.km) * 10) / 10
        };
    }

    async despachar({ repartidorId, pedidoIds, usuario }) {
        // Las compras llegan las 24 horas, pero los repartidores solo salen dentro de la jornada.
        if (!enJornada(this.tienda.zona, { libre: this.tienda.horarioLibre }, this.reloj())) {
            throw new AppError(409, 'Fuera del horario de reparto: los repartidores salen de lunes a sábado, de 08:00 a 16:00', { action: TEXTO_HORARIO });
        }
        const { pedidos, avisos, afectados } = await this.transactions.run('dispatch_orders', async (db) => {
            const pedidos = new Map();
            for (const id of pedidoIds.toSorted((a, b) => Number(a) - Number(b))) {
                const pedido = await this.orders.bloquear(id, db);
                if (!pedido) throw new AppError(404, `El pedido #${id} no existe`);
                if (pedido.estado !== 'preparando') throw new AppError(409, `El pedido #${id} ya no está listo para salir`, { action: 'Actualice la lista de repartos.' });
                pedidos.set(String(pedido.id), pedido);
            }
            const repartidor = await this.dispatch.bloquearRepartidor(repartidorId, db);
            if (!repartidor) throw new AppError(404, 'Repartidor no encontrado');
            if (!repartidor.activo) throw new AppError(409, `${repartidor.nombre} no está disponible`);

            const entregas = [];
            for (const pedido of pedidos.values()) entregas.push(await this.deliveries.asegurar(pedido.id, this.tienda, db));
            const hoy = fechaLocal(this.tienda.zona, this.reloj());
            // En modo demostración (sin horario) también salen los de la próxima jornada.
            const futura = !this.tienda.horarioLibre && entregas.find((e) => e.fecha_entrega > hoy);
            if (futura) throw new AppError(409, `El pedido #${futura.pedido_id} sale ${cuandoSale(futura.fecha_entrega, this.tienda.zona)}: todavía no puede salir`);
            // Si ya está en la calle, los pedidos se suman a su viaje y se recalcula la ruta.
            if (repartidor.ocupado) return this.#sumarAlViaje({ repartidor, pedidos, entregas, usuario }, db);
            const paradas = ordenarParadas(this.tienda, entregas);
            const viaje = await this.dispatch.crearViaje(repartidor.id, db);
            for (const [i, { pedido_id: pedidoId }] of paradas.entries()) {
                await this.dispatch.asignar({ pedidoId, viajeId: viaje.id, orden: i + 1, repartidor }, db);
                pedidos.set(String(pedidoId), await this.orders.cambiarEstado(pedidoId, OrderStatus.ENVIADO, db));
                await this.orders.registrarHistorial({
                    pedidoId, estadoAnterior: 'preparando', estadoNuevo: OrderStatus.ENVIADO, usuarioId: usuario.id,
                    observacion: `Sale con ${repartidor.nombre}, parada ${i + 1} de ${paradas.length}`
                }, db);
            }
            await this.dispatch.iniciarTramo({ pedidoId: paradas[0].pedido_id, origen: this.tienda }, db);

            const { llegadas } = await this.#estimar(viaje.id, db);
            const avisos = await this.notices.crearVarios([...pedidos.values()].flatMap(
                (pedido) => avisoDeSalida(pedido, repartidor, llegadas.get(String(pedido.id)))
            ), db);
            return { pedidos: [...pedidos.values()], avisos, afectados: [] };
        });

        this.logger.info('Reparto despachado', { type: 'business', event: afectados.length ? 'trip_extended' : 'trip_dispatched', itemCount: pedidos.length, status: 201 });
        for (const pedido of pedidos) this.notifier.estadoPedidoActualizado(pedido);
        // Los clientes que ya esperaban en ese viaje ven la nueva ruta al instante.
        for (const afectado of afectados) this.notifier.entregaActualizada(afectado);
        this.notifier.avisosCreados(avisos);
        this.notifier.repartosActualizados();
        return this.panel();
    }

    /**
     * Suma pedidos a un repartidor que ya está entregando. La parada a la que va ahora no cambia;
     * las que faltan y las nuevas se ordenan otra vez de forma óptima (Held-Karp con tiempos de
     * Dijkstra) desde esa parada y de vuelta a la tienda.
     */
    async #sumarAlViaje({ repartidor, pedidos, entregas, usuario }, db) {
        const viaje = await this.dispatch.viajeActivo(repartidor.id, db);
        if (!viaje || viaje.estado !== 'entregando') {
            throw new AppError(409, `${repartidor.nombre} ya está volviendo a la tienda`, { action: 'Espere a que llegue o envíe los pedidos con otro repartidor.' });
        }
        const todas = await this.dispatch.paradas(viaje.id, {}, db);
        const pendientes = todas.filter((p) => p.estado === OrderStatus.ENVIADO);
        if (pendientes.length + entregas.length > PARADAS_MAXIMAS) {
            throw new AppError(409, `${repartidor.nombre} ya lleva ${pendientes.length} pedidos: con estos pasaría de ${PARADAS_MAXIMAS} por viaje`);
        }
        const [actual, ...faltan] = pendientes;
        const porOrdenar = [...faltan, ...entregas];
        const desde = actual ? destinoDe(actual) : this.tienda;
        const orden = ordenOptimo(desde, porOrdenar.map(destinoDe), { lat: this.tienda.lat, lng: this.tienda.lng }).map((k) => porOrdenar[k]);
        const nuevos = new Set(entregas.map((e) => String(e.pedido_id)));
        let siguiente = Math.max(0, ...todas.map((p) => p.orden ?? 0)) + 1;
        for (const entrega of orden) {
            const pedidoId = entrega.pedido_id;
            if (!nuevos.has(String(pedidoId))) { await this.dispatch.reordenar(pedidoId, siguiente++, db); continue; }
            await this.dispatch.asignar({ pedidoId, viajeId: viaje.id, orden: siguiente++, repartidor }, db);
            pedidos.set(String(pedidoId), await this.orders.cambiarEstado(pedidoId, OrderStatus.ENVIADO, db));
            await this.orders.registrarHistorial({
                pedidoId, estadoAnterior: 'preparando', estadoNuevo: OrderStatus.ENVIADO, usuarioId: usuario.id,
                observacion: `Se suma al viaje de ${repartidor.nombre} (ruta recalculada)`
            }, db);
        }
        const { llegadas } = await this.#estimar(viaje.id, db);
        const afectados = pendientes.map(comoPedido);
        const avisos = await this.notices.crearVarios([
            ...[...pedidos.values()].flatMap((pedido) => avisoDeSalida(pedido, repartidor, llegadas.get(String(pedido.id)))),
            ...afectados.flatMap((pedido) => avisoDeRutaActualizada(pedido, repartidor.nombre, entregas.length, llegadas.get(String(pedido.id))))
        ], db);
        return { pedidos: [...pedidos.values()], avisos, afectados };
    }

    /**
     * Lo que ve un cliente de su repartidor: todo el camino por calles, las paradas numeradas
     * (la suya marcada; las demás sin nombre ni dirección) y el tramo que recorre ahora.
     */
    async rutaParaCliente(entrega, db) {
        const paradas = (await this.dispatch.paradas(entrega.viaje_id, {}, db))
            .filter((p) => !(p.estado === OrderStatus.ENTREGADO && !p.tramo_desde)); // entregadas antes de su turno: no pasa por ahí
        const pendientes = paradas.filter((p) => p.estado === OrderStatus.ENVIADO);
        const { llegadas, regreso } = estimarViaje(pendientes, this.tienda);
        const tuya = (p) => String(p.pedido_id) === String(entrega.pedido_id);
        const actual = pendientes[0];
        const tramo = actual && calcularRecorrido(actual, actual);
        return {
            repartidor: actual?.repartidor ?? entrega.repartidor,
            paradas: paradas.map((p, i) => ({
                orden: i + 1, tuya: tuya(p), entregada: p.estado === OrderStatus.ENTREGADO, actual: p === actual,
                lat: Number(p.destino_lat), lng: Number(p.destino_lng),
                llega_en_segundos: p.estado === OrderStatus.ENVIADO ? llegadas.get(String(p.pedido_id)) ?? null : null
            })),
            camino: trazarViaje(paradas, this.tienda).map((t) => ({
                tuyo: t.pedido_id !== null && String(t.pedido_id) === String(entrega.pedido_id), regreso: t.pedido_id === null, estado: t.estado, ruta: t.ruta
            })),
            tramo_actual: tramo ? { ruta: tramo.ruta, duracion_segundos: tramo.duracion, transcurrido_segundos: tramo.transcurrido } : null,
            vuelve_en_segundos: regreso
        };
    }

    async guardarRepartidor(datos) {
        const guardado = await this.dispatch.guardarRepartidor(datos);
        if (!guardado) throw new AppError(404, 'Repartidor no encontrado');
        this.notifier.repartosActualizados();
        return this.panel();
    }

    /**
     * Dentro de la transacción que marca un pedido como entregado: el repartidor sigue con la próxima
     * parada o vuelve a la tienda. Devuelve lo que hay que avisar después del COMMIT.
     */
    async alEntregar(pedido, db) {
        const viajeId = (await this.deliveries.buscar(pedido.id, db))?.viaje_id;
        if (!viajeId) return { avisos: [], afectados: [] };
        await this.dispatch.bloquearViaje(viajeId, db);
        const entrega = await this.deliveries.buscar(pedido.id, db);
        const pendientes = await this.dispatch.paradas(viajeId, { soloPendientes: true }, db);
        // Una parada que aún esperaba turno no cambia el tramo actual.
        if (!entrega.tramo_desde) return { avisos: [], afectados: pendientes.map(comoPedido) };

        const { posicion } = calcularRecorrido(entrega, { estado: OrderStatus.ENVIADO });
        const [siguiente] = pendientes;
        if (!siguiente) {
            await this.dispatch.iniciarRegreso(viajeId, posicion, db);
            return { avisos: [], afectados: [] };
        }
        await this.dispatch.iniciarTramo({ pedidoId: siguiente.pedido_id, origen: posicion }, db);
        const { llegadas } = await this.#estimar(viajeId, db);
        const avisos = await this.notices.crearVarios(
            avisoDeSiguiente(comoPedido(siguiente), siguiente.repartidor, llegadas.get(String(siguiente.pedido_id))), db
        );
        return { avisos, afectados: pendientes.map(comoPedido) };
    }

    // Cuántas paradas hay antes de este pedido y en cuánto llega.
    async turno(entrega, db) {
        const pendientes = await this.dispatch.paradas(entrega.viaje_id, { soloPendientes: true }, db);
        const { llegadas } = estimarViaje(pendientes, this.tienda);
        return {
            antes: Math.max(0, pendientes.findIndex((p) => String(p.pedido_id) === String(entrega.pedido_id))),
            segundos: llegadas.get(String(entrega.pedido_id)) ?? 0
        };
    }

    bloquearViaje(id, db) {
        return this.dispatch.bloquearViaje(id, db);
    }

    // La llama la tarea periódica: el repartidor que ya volvió queda disponible.
    async finalizarRegresos() {
        for (const id of await this.dispatch.viajesRegresando()) {
            const avisos = await this.transactions.run('trip_finished', async (db) => {
                const viaje = await this.dispatch.bloquearViaje(id, db);
                if (viaje?.estado !== 'regresando' || !this.#regreso(viaje).llego) return null;
                await this.dispatch.terminarViaje(id, db);
                return this.notices.crearVarios([avisoDeRegreso(viaje.nombre)], db);
            });
            if (!avisos) continue;
            this.logger.info('Repartidor de vuelta en la tienda', { type: 'business', event: 'trip_finished', status: 200 });
            this.notifier.avisosCreados(avisos);
            this.notifier.repartosActualizados();
        }
    }

    #regreso({ regreso_lat: lat, regreso_lng: lng, regreso_desde: desde }) {
        return calcularTramo({ origen: { lat, lng }, destino: { lat: this.tienda.lat, lng: this.tienda.lng }, desde });
    }

    async #estimar(viajeId, db) {
        return estimarViaje(await this.dispatch.paradas(viajeId, { soloPendientes: true }, db), this.tienda);
    }

    async #presentar({ viaje_id: viajeId, viaje_estado: viajeEstado, salio_en: salioEn, regreso_lat, regreso_lng, regreso_desde, ...repartidor }) {
        if (!viajeId) return { ...repartidor, estado: 'en_tienda', viaje: null };
        const paradas = await this.dispatch.paradas(viajeId);
        const pendientes = paradas.filter((p) => p.estado === OrderStatus.ENVIADO);
        const { llegadas, regreso } = estimarViaje(pendientes, this.tienda);
        const tramo = viajeEstado === 'regresando'
            ? this.#regreso({ regreso_lat, regreso_lng, regreso_desde })
            : pendientes[0] && calcularRecorrido(pendientes[0], pendientes[0]);
        return {
            ...repartidor,
            estado: viajeEstado,
            viaje: {
                id: viajeId,
                salio_en: salioEn,
                camino: trazarViaje(paradas, this.tienda, viajeEstado === 'regresando' ? { lat: regreso_lat, lng: regreso_lng } : null),
                tramo: tramo ? tramoPublico(tramo) : null,
                vuelve_en_segundos: viajeEstado === 'regresando' ? tramo.duracion - tramo.transcurrido : regreso,
                paradas: paradas.map((p) => ({
                    pedido_id: Number(p.pedido_id), cliente_id: p.usuario_id === null ? null : Number(p.usuario_id), cliente: p.nombre_cliente, telefono: p.telefono_contacto, direccion: p.direccion,
                    destino: { lat: p.destino_lat, lng: p.destino_lng }, estado: p.estado, en_puerta: p.estado === OrderStatus.ENVIADO && Boolean(p.llego_en),
                    prendas: p.prendas, entregado_en: p.estado === OrderStatus.ENTREGADO ? p.estado_desde : null,
                    llega_en_segundos: llegadas.get(String(p.pedido_id)) ?? null
                }))
            }
        };
    }
}

// Una parada trae los datos del pedido que necesitan los avisos.
const comoPedido = ({ pedido_id: id, usuario_id, nombre_cliente, estado }) => ({ id, usuario_id, nombre_cliente, estado });

module.exports = { DispatchService };
