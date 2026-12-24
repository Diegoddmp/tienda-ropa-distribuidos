// Arranque estándar de un microservicio (Template Method):
//   1. verificar configuración obligatoria   2. preparar dependencias (migraciones)
//   3. crear el servidor HTTP                4. escuchar en host:puerto
// Si algo falla antes de escuchar, se registra y el proceso termina con código 1.

/**
 * @param {{
 *   logger, port: number, host: string,
 *   validateConfig?: () => void,
 *   prepare?: () => Promise<unknown>,
 *   createServer: () => import('node:http').Server | { server: import('node:http').Server }
 * }} opciones
 */
async function startService({ logger, port, host, validateConfig, prepare, createServer }) {
    try {
        validateConfig?.();
        await prepare?.();
    } catch (error) {
        logger.error('No se pudo preparar el servicio', { type: 'application', event: 'startup_failed', code: error.code });
        process.exit(1);
    }

    const creado = createServer();
    const server = creado.server || creado;
    server.listen(port, host, () => {
        logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
    });
    return creado;
}

module.exports = { startService };
