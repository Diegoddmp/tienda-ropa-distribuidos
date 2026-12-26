// Reparto con empleados propios: quién sale, con qué pedidos, en qué orden, y su regreso a la tienda.
// Orden de bloqueo en todos los casos: pedidos → viaje. Evita interbloqueos.
const { AppError } = require('@tienda/shared');
const { OrderStatus } = require('../domain/OrderStatus');
const { calcularRecorrido, calcularTramo } = require('../domain/delivery/reparto');
const { fechaLocal } = require('../domain/delivery/envio');
const { PARADAS_MAXIMAS, ordenarParadas, estimarViaje, trazarViaje } = require('../domain/delivery/viaje');
const { avisoDeSalida, avisoDeSiguiente, avisoDeRegreso } = require('../domain/avisos');

const tramoPublico = ({ ruta, duracion, transcurrido }) => ({ ruta, duracion_segundos: duracion, transcurrido_segundos: transcurrido });

class DispatchService {
    constructor({ dispatchRepository, orderRepository, deliveryRepository, noticeRepository, transactions, notifier, logger, tienda }) {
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
            paradas_maximas: PARADAS_MAXIMAS,
            por_preparar: pedidos.filter((p) => p.estado === 'pendiente'),
            por_despachar: pedidos.filter((p) => p.estado === 'preparando'),
            repartidores: await Promise.all(repartidores.map((r) => this.#presentar(r)))
        };
    }

    async despachar({ repartidorId, pedidoIds, usuario }) {
        const { pedidos, avisos } = await this.transactions.run('dispatch_orders', async (db) => {
            const pedidos = new Map();
            for (const id of pedidoIds.toSorted((a, b) => Number(a) - Number(b))) {
                const pedido = await this.orders.bloquear(id, db);
                if (!pedido) throw new AppError(404, `El pedido #${id} no existe`);
                if (pedido.estado !== 'preparando') throw new AppError(409, `El pedido #${id} ya no está listo para salir`, { action: 'Actualice la lista de repartos.' });
                pedidos.set(String(pedido.id), pedido);
            }
            const repartidor = await this.dispatch.bloquearRepartidor(repartidorId, db);
            if (!repartidor) throw new AppError(404, 'Repartidor no encontrado');
            if (!repartidor.activo || repartidor.ocupado) throw new AppError(409, `${repartidor.nombre} no está disponible en la tienda`);

            const entregas = [];
            for (const pedido of pedidos.values()) entregas.push(await this.deliveries.asegurar(pedido.id, this.tienda, db));
            const hoy = fechaLocal(this.tienda.zona);
            const futura = entregas.find((e) => e.fecha_entrega > hoy);
            if (futura) throw new AppError(409, `El pedido #${futura.pedido_id} es para mañana: todavía no puede salir`);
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
            return { pedidos: [...pedidos.values()], avisos };
        });

        this.logger.info('Reparto despachado', { type: 'business', event: 'trip_dispatched', itemCount: pedidos.length, status: 201 });
        for (const pedido of pedidos) this.notifier.estadoPedidoActualizado(pedido);
        this.notifier.avisosCreados(avisos);
        this.notifier.repartosActualizados();
        return this.panel();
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
                    pedido_id: Number(p.pedido_id), cliente: p.nombre_cliente, telefono: p.telefono_contacto, direccion: p.direccion,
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
