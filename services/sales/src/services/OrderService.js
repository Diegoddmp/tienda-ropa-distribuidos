// Casos de uso de pedidos: consultar y cambiar su estado (incluida la cancelación,
// que devuelve stock y reembolsa el pago en la MISMA transacción).
const { AppError, esAdministrador } = require('@tienda/shared');
const { OrderStatus } = require('../domain/OrderStatus');
const { esDueno } = require('../domain/purchase');

class OrderService {
    constructor({ orderRepository, inventoryRepository, paymentRepository, transactions, notifier, logger }) {
        this.orders = orderRepository;
        this.inventory = inventoryRepository;
        this.payments = paymentRepository;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
    }

    // El administrador ve todos los pedidos; el cliente, solo los suyos.
    listar(usuario) {
        return this.orders.listar({ usuarioId: esAdministrador(usuario) ? null : usuario.id });
    }

    async obtener(id, usuario) {
        const pedido = await this.orders.buscarConPago(id);
        if (!pedido) throw new AppError(404, 'Pedido no encontrado');
        if (!esAdministrador(usuario) && !esDueno(usuario, pedido)) {
            throw new AppError(403, 'No puede consultar pedidos de otros clientes');
        }
        return { pedido, detalles: await this.orders.detalles(id) };
    }

    // Administrador: cualquier transición permitida.
    // Cliente: solo cancelar su propio pedido mientras está 'pendiente'.
    async cambiarEstado({ id, estado, observacion, usuario }) {
        const admin = esAdministrador(usuario);
        if (!admin && estado !== OrderStatus.CANCELADO) {
            throw new AppError(403, 'Solo un administrador puede cambiar el estado del pedido');
        }

        const resultado = await this.transactions.run('update_order_status', async (db) => {
            // Bloquear el pedido: dos cambios simultáneos se ejecutan uno después del otro.
            const pedido = await this.orders.bloquear(id, db);
            if (!pedido) throw new AppError(404, 'Pedido no encontrado');
            const estadoAnterior = pedido.estado;

            if (!admin) this.#asegurarCancelacionDeCliente(usuario, pedido);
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
            return { pedido: { ...actualizado, ...estadoPago }, devoluciones, pago };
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
        this.notifier.estadoPedidoActualizado(resultado.pedido);
        if (resultado.devoluciones.length) this.notifier.inventarioActualizado();
        return resultado;
    }

    #asegurarCancelacionDeCliente(usuario, pedido) {
        if (!esDueno(usuario, pedido)) {
            throw new AppError(403, 'No puede modificar pedidos de otros clientes');
        }
        if (pedido.estado !== OrderStatus.PENDIENTE) {
            throw new AppError(409, 'Solo puede cancelar pedidos pendientes', {
                action: 'Contacte a la tienda para gestionar este pedido.'
            });
        }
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
