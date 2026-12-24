// Punto de entrada de Realtime: valida configuración, se suscribe al bus de eventos y escucha.
// Servicio interno: el API Gateway le reenvía /socket.io/ (polling y WebSocket).
const { startService, secretoJwt } = require('@tienda/shared');

if (require.main === module) {
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');
    const { createRealtimeServer } = require('./src/app');
    const { createEventBus } = require('./src/infrastructure/createEventBus');

    startService({
        logger,
        port: config.port,
        host: config.host,
        validateConfig: () => { secretoJwt(); },
        createServer: () => createRealtimeServer({ eventBus: createEventBus({ url: config.eventBusUrl, logger }) })
    });
}

module.exports = { createRealtimeServer: (...args) => require('./src/app').createRealtimeServer(...args) };
