// Punto de entrada de Sales: carga .env, valida configuración, migra sales_db y escucha.
// La construcción de la aplicación está en src/app.js.
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.SALES_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const { startService, migrarAlIniciar, secretoJwt, tokenInterno, createPool } = require('@tienda/shared');

if (require.main === module) {
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');
    const { createSalesServer } = require('./src/app');
    const { createEventBus } = require('./src/infrastructure/events/createEventBus');
    const pool = createPool({ logger });
    // Bus de eventos (Redis): Sales publica y el servicio Realtime entrega por WebSocket.
    const eventBus = createEventBus({ url: config.eventBusUrl, logger });

    startService({
        logger,
        port: config.port,
        host: config.host,
        validateConfig: () => { secretoJwt(); tokenInterno(); },
        // Primero se aplican las migraciones pendientes de sales_db; luego se aceptan peticiones.
        prepare: () => migrarAlIniciar(pool, config.migrationsDir, logger),
        createServer: () => {
            const creado = createSalesServer({ pool, eventBus });
            const timer = creado.container.orderAutomationService.iniciar(config.pedidosAutomaticos.intervaloMs);
            creado.server.once('close', () => clearInterval(timer));
            return creado;
        }
    });
}

module.exports = { createSalesServer: (...args) => require('./src/app').createSalesServer(...args) };
