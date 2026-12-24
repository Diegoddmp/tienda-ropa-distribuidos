// Notificador de Sales (patrón Observer / Publisher): publica los eventos de negocio en el
// bus de eventos. Sales ya no tiene Socket.IO: el servicio Realtime recibe estos mensajes y
// los entrega a los navegadores. Los servicios llaman notifier.pedidoCreado(...) sin saber
// cómo llega el aviso; en pruebas o sin tiempo real se usa NullNotifier.
const { crearMensaje, SALA_ADMINS, salaUsuario } = require('@tienda/shared');

class EventBusNotifier {
    /** @param {{ bus: { publicar(mensaje): Promise<void> } }} deps */
    constructor({ bus }) {
        this.bus = bus;
    }

    // Todo el catálogo (incluidos visitantes anónimos) refresca la disponibilidad.
    inventarioActualizado() {
        this.#publicar('inventory:update', [], null);
    }

    pedidoCreado(pedido, datos) {
        this.#publicar('order:new', this.#salasDelPedido(pedido), datos);
    }

    estadoPedidoActualizado(pedido) {
        this.#publicar('order:status', this.#salasDelPedido(pedido), pedido);
    }

    // Solo a los administradores y al dueño del pedido.
    #salasDelPedido(pedido) {
        const salas = [SALA_ADMINS];
        if (pedido.usuario_id !== null && pedido.usuario_id !== undefined) salas.push(salaUsuario(pedido.usuario_id));
        return salas;
    }

    // Se llama después del COMMIT. No se espera la entrega: el aviso no bloquea la respuesta.
    #publicar(evento, salas, datos) {
        this.bus.publicar(crearMensaje({ evento, salas, datos, origen: 'sales' }));
    }
}

// Implementación vacía (Null Object) para usar los servicios sin tiempo real.
class NullNotifier {
    inventarioActualizado() {}
    pedidoCreado() {}
    estadoPedidoActualizado() {}
}

module.exports = { EventBusNotifier, NullNotifier };
