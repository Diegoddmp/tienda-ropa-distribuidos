// Crea el bus de eventos de Realtime (Factory).
// - Con EVENT_BUS_URL: se suscribe al canal de Redis donde publica Sales.
// - Sin él: bus en memoria (arranque local aislado y pruebas).
const { createClient } = require('redis');
const { RedisEventBus, MemoryEventBus, createAvailabilityLogger } = require('@tienda/shared');

function createEventBus({ url, logger }) {
    if (!url) return new MemoryEventBus();
    const logAvailability = createAvailabilityLogger(logger);
    const opciones = { url, socket: { connectTimeout: 2000, reconnectStrategy: (intentos) => Math.min(intentos * 200, 5000) } };
    // Un cliente en modo suscripción no ejecuta otros comandos: PING va por un cliente aparte.
    const control = createClient({ ...opciones, disableOfflineQueue: true });
    const suscriptor = createClient(opciones);
    for (const cliente of [control, suscriptor]) {
        // Sin este manejador, un error de socket terminaría el proceso.
        cliente.on('error', () => logAvailability('event-bus', false));
        cliente.connect().catch(() => {});
    }
    suscriptor.on('ready', () => logAvailability('event-bus', true));
    const bus = new RedisEventBus({ suscriptor, logger });
    bus.ping = () => control.ping();
    bus.cerrar = async () => {
        await Promise.all([control, suscriptor].map((c) => c.close().catch(() => c.destroy())));
    };
    return bus;
}

module.exports = { createEventBus };
