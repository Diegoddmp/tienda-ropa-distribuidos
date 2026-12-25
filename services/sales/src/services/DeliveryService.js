// Casos de uso de la entrega: ver el recorrido, cambiar el lugar y chatear mientras el pedido está activo.
const { AppError, PERMISOS, tienePermiso } = require('@tienda/shared');
const { esDueno } = require('../domain/purchase');
const { OrderStatus } = require('../domain/OrderStatus');
const { centavosATexto } = require('../domain/money');
const reparto = require('../domain/delivery/reparto');
const { asegurarCobertura } = require('../domain/delivery/envio');
const { responderA } = require('../domain/delivery/respuestas');
const { avisosDeLlegada, avisosDeMensajeTienda } = require('../domain/avisos');

const MENSAJES_VISIBLES = 100;

class DeliveryService {
    constructor({ orderRepository, deliveryRepository, noticeRepository, dispatchService, transactions, notifier, logger, tienda }) {
        this.orders = orderRepository;
        this.deliveries = deliveryRepository;
        this.notices = noticeRepository;
        this.dispatch = dispatchService;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
        this.tienda = tienda;
    }

    async obtener(pedidoId, usuario) {
        const pedido = this.#asegurarAcceso(await this.orders.buscar(pedidoId), usuario, PERMISOS.PEDIDOS_VER_TODOS);
        return this.#presentar(pedido);
    }

    // Lo que necesita la página de pago: dónde está la tienda y la última dirección usada.
    async datosParaPagar(usuario) {
        return { tienda: this.#ubicacionTienda(), anterior: await this.deliveries.anteriorDe(usuario.id) };
    }

    async cotizar(pedidoId, destino, usuario) {
        const pedido = this.#asegurarAcceso(await this.orders.buscar(pedidoId), usuario, PERMISOS.PEDIDOS_DESPACHAR);
        this.#asegurarActivo(pedido);
        return { recargo: centavosATexto(this.#recargo(await this.#entregaDe(pedido), pedido, destino)) };
    }

    async cambiarDestino({ pedidoId, destino, direccion, referencia, usuario }) {
        const { pedido, entrega, mensaje, aviso } = await this.transactions.run('change_delivery', async (db) => {
            const pedido = this.#asegurarAcceso(await this.orders.bloquear(pedidoId, db), usuario, PERMISOS.PEDIDOS_DESPACHAR);
            this.#asegurarActivo(pedido);
            let actual = await this.#entregaDe(pedido, db);
            if (actual.viaje_id) {
                // Con el viaje bloqueado, el repartidor no cambia de tramo mientras se calcula la nueva ruta.
                await this.dispatch.bloquearViaje(actual.viaje_id, db);
                actual = await this.#entregaDe(pedido, db);
            }
            const recargo = centavosATexto(this.#recargo(actual, pedido, destino));
            const enCamino = pedido.estado === OrderStatus.ENVIADO && !reparto.esperaTurno(actual, pedido.estado);
            const entrega = await this.deliveries.cambiarDestino({
                pedidoId, destino, direccion, referencia, recargo, enCamino,
                // En camino, la nueva ruta empieza donde va el repartidor y no en la tienda.
                origen: enCamino ? reparto.calcularRecorrido(actual, pedido).posicion : this.tienda
            }, db);
            const extra = Number(recargo) > 0 ? ` Recargo de envío: $${recargo} (simulado).` : '';
            const mensaje = await this.deliveries.crearMensaje({
                pedidoId, autor: 'repartidor', texto: `Listo, ya tengo el nuevo lugar de entrega.${extra}`
            }, db);
            const aviso = await this.notices.crear({
                tipo: 'cambio_entrega', pedidoId, mensaje: `Cambio de entrega: pedido #${pedidoId} tiene un nuevo lugar.${extra}`
            }, db);
            return { pedido, entrega, mensaje, aviso };
        });

        this.logger.info('Lugar de entrega actualizado', { type: 'business', event: 'delivery_changed', status: 200 });
        this.notifier.entregaActualizada(pedido);
        this.notifier.repartosActualizados();
        this.notifier.mensajesCreados(pedido, [mensaje]);
        this.notifier.avisosCreados([aviso]);
        return this.#presentar(pedido, entrega);
    }

    async mensajes(pedidoId, usuario) {
        this.#asegurarAcceso(await this.orders.buscar(pedidoId), usuario, PERMISOS.PEDIDOS_VER_TODOS);
        return this.deliveries.mensajes(pedidoId, MENSAJES_VISIBLES);
    }

    async enviarMensaje({ pedidoId, texto, usuario }) {
        const { pedido, mensajes, avisos } = await this.transactions.run('send_message', async (db) => {
            const pedido = this.#asegurarAcceso(await this.orders.bloquear(pedidoId, db), usuario, PERMISOS.PEDIDOS_DESPACHAR);
            this.#asegurarActivo(pedido);
            const autor = esDueno(usuario, pedido) ? 'cliente' : 'tienda';
            const previos = autor === 'cliente' ? await this.deliveries.mensajes(pedidoId, MENSAJES_VISIBLES, db) : [];
            const mensajes = [await this.deliveries.crearMensaje({ pedidoId, autor, texto }, db)];
            const avisos = [];
            if (autor === 'cliente') {
                const { avisar, respuesta } = await this.#respuestaAutomatica(pedido, texto, db);
                // Si una persona de la tienda ya está conversando, el repartidor automático no interrumpe.
                const atiendeTienda = previos.findLast((m) => m.autor !== 'cliente')?.autor === 'tienda';
                if (!atiendeTienda) mensajes.push(await this.deliveries.crearMensaje({ pedidoId, autor: 'repartidor', texto: respuesta }, db));
                const tipo = avisar ?? (atiendeTienda ? 'mensaje_pedido' : null);
                if (tipo) avisos.push(await this.notices.crear({ tipo, pedidoId, mensaje: textoDeAviso(tipo, pedidoId, texto) }, db));
            } else {
                avisos.push(...await this.notices.crearVarios(avisosDeMensajeTienda(pedido), db));
            }
            return { pedido, mensajes, avisos };
        });

        // El texto del chat no se escribe en los logs.
        this.logger.info('Mensaje de pedido enviado', { type: 'business', event: 'order_message_sent', status: 201 });
        this.notifier.mensajesCreados(pedido, mensajes);
        if (avisos.length) this.notifier.avisosCreados(avisos);
        return mensajes;
    }

    // La llama la tarea periódica. Cada llegada se avisa una sola vez, aunque haya varias réplicas.
    async avisarLlegadas() {
        for (const id of await this.deliveries.enCaminoSinLlegar()) {
            const resultado = await this.transactions.run('delivery_arrived', async (db) => {
                const pedido = await this.orders.bloquear(id, db);
                if (pedido?.estado !== OrderStatus.ENVIADO) return null;
                const entrega = await this.#entregaDe(pedido, db);
                if (entrega.llego_en || !reparto.calcularRecorrido(entrega, pedido).llego) return null;
                await this.deliveries.marcarLlegada(id, db);
                const mensaje = await this.deliveries.crearMensaje({
                    pedidoId: id, autor: 'repartidor', texto: 'Ya llegué a tu casa con tu pedido. Cuando lo tengas, pulsa «Ya lo recibí».'
                }, db);
                return { pedido, mensaje, avisos: await this.notices.crearVarios(avisosDeLlegada(pedido, entrega.repartidor ?? 'El repartidor'), db) };
            });
            if (!resultado) continue;
            this.logger.info('El repartidor llegó al destino', { type: 'business', event: 'delivery_arrived', status: 200 });
            this.notifier.entregaActualizada(resultado.pedido);
            this.notifier.repartosActualizados();
            this.notifier.mensajesCreados(resultado.pedido, [resultado.mensaje]);
            this.notifier.avisosCreados(resultado.avisos);
        }
    }

    async #respuestaAutomatica(pedido, texto, db) {
        const { entrega, espera, duracion, transcurrido } = await this.#situacion(pedido, db);
        return responderA(texto, {
            estado: pedido.estado, envio: entrega.tipo_envio, antes: espera?.antes ?? 0, restante: espera?.segundos ?? duracion - transcurrido
        });
    }

    #entregaDe(pedido, db) {
        return this.deliveries.asegurar(pedido.id, this.tienda, db);
    }

    #ubicacionTienda() {
        return { lat: this.tienda.lat, lng: this.tienda.lng, direccion: this.tienda.direccion };
    }

    // `espera` solo existe si el repartidor ya salió y antes tiene otras paradas.
    async #situacion(pedido, db, entrega = null) {
        const actual = entrega ?? await this.#entregaDe(pedido, db);
        const espera = reparto.esperaTurno(actual, pedido.estado) ? await this.dispatch.turno(actual, db) : null;
        return { entrega: actual, espera, ...reparto.calcularRecorrido(actual, pedido) };
    }

    #recargo(entrega, pedido, destino) {
        asegurarCobertura(this.tienda, destino);
        if (!reparto.cambioConRecargo(entrega, pedido.estado)) return 0;
        return reparto.recargoCentavos({ lat: entrega.destino_lat, lng: entrega.destino_lng }, destino);
    }

    #asegurarAcceso(pedido, usuario, permiso) {
        if (!pedido) throw new AppError(404, 'Pedido no encontrado');
        if (!esDueno(usuario, pedido) && !tienePermiso(usuario, permiso)) {
            throw new AppError(403, 'No puede acceder a la entrega de otros clientes');
        }
        return pedido;
    }

    #asegurarActivo({ estado }) {
        if (OrderStatus.esFinal(estado)) throw new AppError(409, 'El pedido ya terminó: la entrega y el chat están cerrados');
    }

    async #presentar(pedido, conocida = null) {
        const { entrega, espera, ruta, duracion, transcurrido, llego } = await this.#situacion(pedido, undefined, conocida);
        return {
            pedido_id: Number(pedido.id),
            estado: pedido.estado,
            tipo_envio: entrega.tipo_envio,
            fecha_entrega: entrega.fecha_entrega,
            repartidor: entrega.repartidor && { nombre: entrega.repartidor, vehiculo: entrega.vehiculo, placa: entrega.placa },
            tienda: this.#ubicacionTienda(),
            destino: { lat: entrega.destino_lat, lng: entrega.destino_lng, direccion: entrega.direccion, referencia: entrega.referencia },
            recargo: entrega.recargo,
            llego: pedido.estado === OrderStatus.ENVIADO && llego,
            // Mientras atiende a otros clientes no se muestra por dónde va: solo cuántos faltan y el estimado.
            espera: espera && { entregas_antes: espera.antes, llega_en_segundos: espera.segundos },
            ruta: espera ? [] : ruta,
            duracion_segundos: duracion,
            transcurrido_segundos: transcurrido
        };
    }
}

function textoDeAviso(tipo, pedidoId, texto) {
    const corto = [...texto].slice(0, 120).join('');
    return `${tipo === 'emergencia' ? 'Emergencia' : 'Mensaje'}: pedido #${pedidoId}, «${corto}»`;
}

module.exports = { DeliveryService };
