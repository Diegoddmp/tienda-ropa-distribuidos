// Punto de entrada de Auth: carga .env, valida configuración, migra auth_db y escucha.
// La construcción de la aplicación está en src/app.js.
const { resolve } = require('node:path');
if (require.main === module) {
    require('dotenv').config({ path: process.env.AUTH_ENV_FILE || resolve(__dirname, '.env'), quiet: true });
}
const { startService, migrarAlIniciar, secretoJwt, createPool } = require('@tienda/shared');

if (require.main === module) {
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');
    const { createAuthServer } = require('./src/app');
    const pool = createPool({ logger });

    startService({
        logger,
        port: config.port,
        host: config.host,
        // Falla al arrancar si falta el secreto, en vez de fallar en el primer login.
        validateConfig: () => { secretoJwt(); },
        // Primero se aplican las migraciones pendientes de auth_db; luego se aceptan peticiones.
        prepare: () => migrarAlIniciar(pool, config.migrationsDir, logger),
        createServer: () => createAuthServer({ pool })
    });
}

// Compatibilidad con las pruebas existentes: createAuthServer(pool, { verificarGoogle, loginLimit })
// devuelve directamente el http.Server. El código nuevo usa src/app.js (devuelve { app, server, container }).
function createAuthServer(pool, opciones = {}) {
    return require('./src/app').createAuthServer({ ...(pool ? { pool } : {}), ...opciones }).server;
}

module.exports = { createAuthServer };
