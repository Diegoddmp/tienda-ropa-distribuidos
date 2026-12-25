// Casos de uso de pedidos: consultar y cambiar su estado (incluida la cancelación,
// que devuelve stock y reembolsa el pago en la MISMA transacción).
const { AppError, PERMISOS, tienePermiso } = require('@tienda/shared');
const { OrderStatus } = require('../domain/OrderStatus');
const { permisoParaEstado, esAccionDelDueno, asegurarAccionDelDueno } = require('../domain/orderPermissions');
const { esDueno } = require('../domain/purchase');
const { avisosDeEstado } = require('../domain/avisos');
const { calcularRecorrido } = require('../domain/delivery/reparto');

class OrderService {
    constructor({ orderRepository, inventoryRepository, paymentRepository, noticeRepository, deliveryRepository, dispatchService, confirmarSegundos, transactions, notifier, logger }) {
        this.orders = orderRepository;
        this.inventory = inventoryRepository;
        this.payments = paymentRepository;
        this.notices = noticeRepository;
        this.deliveries = deliveryRepository;
        this.dispatch = dispatchService;
        this.confirmarSegundos = confirmarSegundos;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
    }

    // Con pedidos:ver-todos se ven todos los pedidos; si no, solo los propios.
    // soloPropios: «Mis pedidos» del administrador, que también puede comprar.
    listar(usuario, { soloPropios = false } = {}) {
        const verTodos = !soloPropios && tienePermiso(usuario, PERMISOS.PEDIDOS_VER_TODOS);
        return this.orders.listar({ usuarioId: verTodos ? null : usuario.id });
    }

    async obtener(id, usuario) {
        const pedido = await this.orders.buscarConPago(id);
        if (!pedido) throw new AppError(404, 'Pedido no encontrado');
        if (!tienePermiso(usuario, PERMISOS.PEDIDOS_VER_TODOS) && !esDueno(usuario, pedido)) {
            throw new AppError(403, 'No puede consultar pedidos de otros clientes');
        }
        return { pedido, detalles: await this.orders.detalles(id) };
    }

    // Administrador: cualquier transición válida. Cliente: solo con su propio pedido, cancelarlo si
    // está pendiente o confirmar que lo recibió si fue enviado (reglas en domain/orderPermissions.js).
    async cambiarEstado({ id, estado, observacion, usuario }) {
        const autorizado = tienePermiso(usuario, permisoParaEstado(estado));
        if (!autorizado && !esAccionDelDueno(estado)) {
            throw new AppError(403, 'No tiene permisos para cambiar el pedido a ese estado');
        }

        if (estado === OrderStatus.ENVIADO) {
            throw new AppError(409, 'Un pedido sale de la tienda con un repartidor', { action: 'Organice el reparto con POST /api/repartos.' });
        }

        const resultado = await this.transactions.run('update_order_status', async (db) => {
            // Bloquear el pedido: dos cambios simultáneos se ejecutan uno después del otro.
            const pedido = await this.orders.bloquear(id, db);
            if (!pedido) throw new AppError(404, 'Pedido no encontrado');
            const estadoAnterior = pedido.estado;

            if (!autorizado) {
                if (!esDueno(usuario, pedido)) throw new AppError(403, 'No puede modificar pedidos de otros clientes');
                asegurarAccionDelDueno(estadoAnterior, estado);
                if (estado === OrderStatus.ENTREGADO && !await this.#haLlegado(pedido, db)) {
                    throw new AppError(409, 'El repartidor todavía no llega a tu casa', { action: 'Confirma cuando tengas el pedido.' });
                }
            }
            OrderStatus.asegurarTransicion(estadoAnterior, estado);

            const actualizado = await this.orders.cambiarEstado(id, estado, db);
            await this.orders.registrarHistorial({
                pedidoId: id, estadoAnterior, estadoNuevo: estado, usuarioId: usuario.id,
                observacion: observacion?.trim() || null
            }, db);

            let devoluciones = [];
            let pago = null;
            if (estado === OrderStatus.CANCELADO) {
                devoluciones = await this.#devolverStock(id, usuario.id, db);
                pago = await this.payments.reembolsarDePedido(id, db);
            }

            // Estado de pago leído dentro de la misma transacción.
            const estadoPago = await this.orders.estadoDePago(id, db);
            const avisos = await this.notices.crearVarios(avisosDeEstado(actualizado), db);
            const reparto = estado === OrderStatus.ENTREGADO ? await this.dispatch.alEntregar(actualizado, db) : null;
            return { pedido: { ...actualizado, ...estadoPago }, devoluciones, pago, avisos, reparto };
        });

        this.logger.info('Estado de pedido actualizado', {
            type: 'business', event: 'order_status_updated', orderStatus: estado, status: 200
        });
        if (resultado.pago) {
            this.logger.info('Pago simulado reembolsado por cancelación', {
                type: 'business', event: 'payment_refunded', status: 200
            });
        }

        // Los eventos se emiten después del COMMIT.
        this.#anunciar(resultado);
        if (resultado.devoluciones.length) this.notifier.inventarioActualizado();
        return resultado;
    }

    // La llama la tarea periódica: si el cliente no confirma, el repartidor no se queda esperando.
    async confirmarVencidas() {
        for (const id of await this.deliveries.sinConfirmar(this.confirmarSegundos)) {
            const resultado = await this.transactions.run('auto_confirm_delivery', async (db) => {
                const pedido = await this.orders.bloquear(id, db);
                if (pedido?.estado !== OrderStatus.ENVIADO || !await this.#haLlegado(pedido, db)) return null;
                const actualizado = await this.orders.cambiarEstado(id, OrderStatus.ENTREGADO, db);
                await this.orders.registrarHistorial({
                    pedidoId: id, estadoAnterior: pedido.estado, estadoNuevo: OrderStatus.ENTREGADO, usuarioId: null, observacion: 'Entrega confirmada automáticamente'
                }, db);
                const avisos = await this.notices.crearVarios(avisosDeEstado(actualizado), db);
                const reparto = await this.dispatch.alEntregar(actualizado, db);
                return { pedido: { ...actualizado, ...await this.orders.estadoDePago(id, db) }, avisos, reparto };
            });
            if (!resultado) continue;
            this.logger.info('Entrega confirmada automáticamente', { type: 'business', event: 'delivery_auto_confirmed', status: 200 });
            this.#anunciar(resultado);
        }
    }

    async #haLlegado(pedido, db) {
        const entrega = await this.deliveries.buscar(pedido.id, db);
        return !entrega || calcularRecorrido(entrega, pedido).llego;
    }

    #anunciar({ pedido, avisos, reparto }) {
        this.notifier.estadoPedidoActualizado(pedido);
        this.notifier.avisosCreados([...avisos, ...(reparto?.avisos ?? [])]);
        if (!reparto) return;
        for (const afectado of reparto.afectados) this.notifier.entregaActualizada(afectado);
        this.notifier.repartosActualizados();
    }

    // Como 'cancelado' es final, la devolución no puede ejecutarse dos veces.
    // El inventario se bloquea en orden de id, igual que la compra, para evitar interbloqueos.
    async #devolverStock(pedidoId, usuarioId, db) {
        const cantidades = await this.orders.cantidadesPorVariante(pedidoId, db);
        const stock = await this.inventory.bloquearStock(cantidades.map((d) => d.variante_id), db);
        const devoluciones = [];

        for (const { variante_id: varianteId, cantidad } of cantidades) {
            const stockAnterior = stock.get(varianteId) ?? 0;
            const stockNuevo = stockAnterior + cantidad;
            await this.inventory.reponerStock(varianteId, stockNuevo, db);
            await this.inventory.registrarDevolucion({ varianteId, pedidoId, usuarioId, cantidad, stockAnterior, stockNuevo }, db);
            devoluciones.push({ variante_id: varianteId, cantidad, stock_nuevo: stockNuevo });
        }
        return devoluciones;
    }
}

module.exports = { OrderService };
