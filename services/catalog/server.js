// Punto de entrada de Catalog: carga .env, valida configuración, migra catalog_db y escucha.
// La construcción de la aplicación está en src/app.js.
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.CATALOG_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const { startService, migrarAlIniciar, secretoJwt, tokenInterno, createPool } = require('@tienda/shared');

if (require.main === module) {
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');
    const { createCatalogServer } = require('./src/app');
    const pool = createPool({ logger });

    startService({
        logger,
        port: config.port,
        host: config.host,
        validateConfig: () => { secretoJwt(); tokenInterno(); },
        // Primero se aplican las migraciones pendientes de catalog_db; luego se aceptan peticiones.
        prepare: () => migrarAlIniciar(pool, config.migrationsDir, logger),
        createServer: () => {
            const creado = createCatalogServer({ pool });
            // Reintento periódico de las altas de inventario pendientes en Sales.
            const timer = creado.container.inventorySyncService.iniciarSincronizacion();
            creado.server.once('close', () => clearInterval(timer));
            return creado;
        }
    });
}

module.exports = { createCatalogServer: (...args) => require('./src/app').createCatalogServer(...args) };
