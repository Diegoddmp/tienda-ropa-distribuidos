// Crea el bus de eventos de Sales a partir de la configuración (Factory).
// - Con EVENT_BUS_URL: Redis pub/sub, compartido con el servicio Realtime.
// - Sin él (arranque local sin Docker): no hay a quién avisar y se usa NullNotifier.
const { createClient } = require('redis');
const { RedisEventBus, createAvailabilityLogger } = require('@tienda/shared');

function createEventBus({ url, logger }) {
    if (!url) return null;
    const logAvailability = createAvailabilityLogger(logger);
    const publicador = createClient({
        url,
        disableOfflineQueue: true,
        socket: { connectTimeout: 2000, reconnectStrategy: (intentos) => Math.min(intentos * 200, 5000) }
    });
    // Sin este manejador, un error de socket terminaría el proceso.
    publicador.on('error', () => logAvailability('event-bus', false));
    publicador.on('ready', () => logAvailability('event-bus', true));
    publicador.connect().catch(() => {});
    const bus = new RedisEventBus({ publicador, logger });
    bus.ping = () => publicador.ping();
    bus.cerrar = () => publicador.close().catch(() => publicador.destroy());
    return bus;
}

module.exports = { createEventBus };
