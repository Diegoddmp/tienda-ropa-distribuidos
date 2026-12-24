// Publica los eventos de negocio de Sales por Socket.IO (patrón Observer / Publisher).
// Los servicios llaman notifier.pedidoCreado(...) sin saber que existe Socket.IO;
// en pruebas o sin tiempo real se usa NullNotifier.
const SALA_ADMINS = 'admins';
const salaUsuario = (id) => `usuario:${id}`;

class SocketNotifier {
    /** @param {{ io: import('socket.io').Server }} deps */
    constructor({ io }) {
        this.io = io;
    }

    // Todo el catálogo (incluidos visitantes anónimos) refresca la disponibilidad.
    inventarioActualizado() {
        this.io.emit('inventory:update');
    }

    pedidoCreado(pedido, datos) {
        this.#notificarPedido('order:new', pedido, datos);
    }

    estadoPedidoActualizado(pedido) {
        this.#notificarPedido('order:status', pedido, pedido);
    }

    // Solo a los administradores y al dueño del pedido.
    // Un mismo socket en ambas salas recibe el evento una sola vez.
    #notificarPedido(evento, pedido, datos) {
        let destino = this.io.to(SALA_ADMINS);
        if (pedido.usuario_id !== null && pedido.usuario_id !== undefined) {
            destino = destino.to(salaUsuario(pedido.usuario_id));
        }
        destino.emit(evento, datos);
    }
}

// Implementación vacía (Null Object) para usar los servicios sin Socket.IO.
class NullNotifier {
    inventarioActualizado() {}
    pedidoCreado() {}
    estadoPedidoActualizado() {}
}

module.exports = { SocketNotifier, NullNotifier, SALA_ADMINS, salaUsuario };
