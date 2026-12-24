// Relevo de eventos: del bus de eventos a los navegadores conectados (patrón Observer).
// Cada réplica de Realtime se suscribe al bus y entrega SOLO a sus propias conexiones
// (io.local): con varias réplicas, cada navegador recibe el evento una sola vez.
class EventRelay {
    /** @param {{ io: import('socket.io').Server, bus, logger }} deps */
    constructor({ io, bus, logger }) {
        this.io = io;
        this.bus = bus;
        this.logger = logger;
        this.cancelar = null;
    }

    async iniciar() {
        this.cancelar = await this.bus.suscribir((mensaje) => this.entregar(mensaje));
    }

    // salas vacío = todos los clientes (también anónimos); si no, solo esas salas.
    // Un socket que está en varias salas recibe el evento una vez.
    entregar({ evento, salas, datos }) {
        let destino = this.io.local;
        for (const sala of salas) destino = destino.to(sala);
        destino.emit(evento, datos);
        this.logger.debug('Evento de tiempo real entregado', {
            type: 'application', event: 'realtime_event_delivered', realtimeEvent: evento, rooms: salas.length
        });
    }

    async detener() {
        await this.cancelar?.();
    }
}

module.exports = { EventRelay };
